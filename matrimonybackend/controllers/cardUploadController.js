import { randomUUID } from 'node:crypto'
import Profile from '../models/Profile.js'

const WEBP_PREFIX = 'data:image/webp;base64,'
const MAX_STORED_PHOTO_BYTES = 1_000_000
const OCR_TIMEOUT_MS = 30_000
const BULK_OCR_TIMEOUT_MS = 60_000
const optionalFields = ['height', 'religion', 'caste', 'star', 'fatherName', 'education', 'district']
const MARRIAGE_STATUSES = [
  'Never Married',
  'Divorced',
  'Widowed',
  'Awaiting Divorce',
  'Separated',
  'Second Marriage'
]

function detectImageExtension(buffer, mimetype) {
  const isJpeg = buffer.length >= 3 && buffer.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))
  const isPng = buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
  const isWebp =
    buffer.length >= 12 &&
    buffer.subarray(0, 4).equals(Buffer.from('RIFF', 'ascii')) &&
    buffer.subarray(8, 12).equals(Buffer.from('WEBP', 'ascii'))

  if (mimetype === 'image/jpeg' && isJpeg) return 'jpg'
  if (mimetype === 'image/png' && isPng) return 'png'
  if (mimetype === 'image/webp' && isWebp) return 'webp'
  return null
}

function getOcrEndpoint(pathname) {
  const ocrServiceUrl = process.env.OCR_SERVICE_URL?.trim()
  if (!ocrServiceUrl) {
    return { errorStatus: 503, error: 'Configure OCR_SERVICE_URL on the backend to enable card extraction.' }
  }
  try {
    return { url: new URL(pathname, ocrServiceUrl) }
  } catch {
    return { errorStatus: 500, error: 'Invalid OCR_SERVICE_URL configuration on the backend.' }
  }
}

async function forwardToOcr(req, res, { pathname, form, timeoutMs, logPrefix, totalSizeKB }) {
  const endpoint = getOcrEndpoint(pathname)
  if (endpoint.error) {
    return res.status(endpoint.errorStatus).json({ error: endpoint.error })
  }

  const requestStartMs = Date.now()
  const clientAbort = new AbortController()
  const onClose = () => {
    if (!res.writableEnded) {
      clientAbort.abort()
    }
  }
  req.on('close', onClose)

  const timeoutSignal = AbortSignal.timeout(timeoutMs)
  const ocrStartMs = Date.now()
  try {
    const response = await fetch(endpoint.url, {
      method: 'POST',
      body: form,
      signal: AbortSignal.any([timeoutSignal, clientAbort.signal])
    })
    const ocrMs = Date.now() - ocrStartMs
    const result = await response.json().catch(() => ({}))
    const totalMs = Date.now() - requestStartMs
    console.info(
      `[${logPrefix}] status=${response.status} sizeKB=${totalSizeKB} ocrMs=${ocrMs} totalMs=${totalMs}`
    )
    if (response.status >= 500) {
      return res.status(502).json({ error: result.error || 'The OCR service could not process the card(s).' })
    }
    if (!response.ok) {
      return res.status(response.status).json({ error: result.error || 'The OCR service rejected the upload.' })
    }
    return res.json(result)
  } catch (err) {
    const ocrMs = Date.now() - ocrStartMs
    const totalMs = Date.now() - requestStartMs
    if (clientAbort.signal.aborted) {
      console.info(`[${logPrefix}] status=aborted sizeKB=${totalSizeKB} ocrMs=${ocrMs} totalMs=${totalMs}`)
      return
    }
    const isTimeout = timeoutSignal.aborted || err?.name === 'TimeoutError'
    console.warn(
      `[${logPrefix}] status=${isTimeout ? 504 : 502} sizeKB=${totalSizeKB} ocrMs=${ocrMs} totalMs=${totalMs} reason=${err?.name || 'Error'}`
    )
    const timeoutSeconds = Math.round(timeoutMs / 1000)
    const message = isTimeout
      ? `OCR extraction timed out after ${timeoutSeconds} seconds. Please retry or enter details manually.`
      : 'Unable to reach the OCR service. Check that it is running.'
    return res.status(isTimeout ? 504 : 502).json({ error: message })
  } finally {
    req.off('close', onClose)
  }
}

export async function extractCandidateCard(req, res) {
  if (!req.file) return res.status(400).json({ error: 'Select a JPEG, PNG, or WEBP card.' })

  const { buffer, mimetype } = req.file
  const ext = detectImageExtension(buffer, mimetype)
  if (!ext) {
    return res.status(415).json({ error: 'Select a valid JPEG, PNG, or WEBP card.' })
  }

  const form = new FormData()
  form.append('image', new Blob([buffer], { type: mimetype }), `card.${ext}`)

  return forwardToOcr(req, res, {
    pathname: '/extract',
    form,
    timeoutMs: OCR_TIMEOUT_MS,
    logPrefix: 'card-extract',
    totalSizeKB: Math.round(buffer.length / 1024)
  })
}

export async function extractCandidateCardsBulk(req, res) {
  const files = Array.isArray(req.files) ? req.files : []
  if (files.length === 0) {
    return res.status(400).json({ error: 'Select 1 to 5 JPEG, PNG, or WEBP cards.' })
  }
  if (files.length > 5) {
    return res.status(400).json({ error: 'You can upload a maximum of 5 cards at a time.' })
  }

  const form = new FormData()
  let totalBytes = 0
  for (let i = 0; i < files.length; i += 1) {
    const file = files[i]
    const ext = detectImageExtension(file.buffer, file.mimetype)
    if (!ext) {
      return res.status(415).json({ error: `Invalid image format for ${file.originalname || `file ${i + 1}`}. Use JPEG, PNG, or WEBP.` })
    }
    totalBytes += file.buffer.length
    form.append('images', new Blob([file.buffer], { type: file.mimetype }), file.originalname || `card-${i + 1}.${ext}`)
  }

  return forwardToOcr(req, res, {
    pathname: '/extract-bulk',
    form,
    timeoutMs: BULK_OCR_TIMEOUT_MS,
    logPrefix: 'card-extract-bulk',
    totalSizeKB: Math.round(totalBytes / 1024)
  })
}

export async function saveCandidateCard(req, res) {
  const body = req.body ?? {}
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const age = typeof body.age === 'string' && /^\d{1,3}$/.test(body.age.trim())
    ? Number(body.age) : NaN
  const phone = typeof body.phone === 'string' ? body.phone.replace(/[\s()-]/g, '') : ''
  if (!name || name.length > 150 || !Number.isInteger(age) || age < 18 || age > 100 ||
      !['Bride', 'Groom', 'Other'].includes(body.gender) || !/^(?:\+91)?[6-9]\d{9}$/.test(phone)) {
    return res.status(400).json({ error: 'Enter a name, age from 18 to 100, gender, and valid Indian mobile number.' })
  }

  const encoded = typeof body.photo === 'string' && body.photo.startsWith(WEBP_PREFIX)
    ? body.photo.slice(WEBP_PREFIX.length) : ''
  if (!encoded || Buffer.byteLength(body.photo) > MAX_STORED_PHOTO_BYTES) {
    return res.status(400).json({ error: 'A compressed WebP photo up to 1 MB is required.' })
  }
  const photo = Buffer.from(encoded, 'base64')
  const isValidWebp =
    photo.toString('base64') === encoded &&
    photo.length >= 12 &&
    photo.subarray(0, 4).equals(Buffer.from('RIFF', 'ascii')) &&
    photo.subarray(8, 12).equals(Buffer.from('WEBP', 'ascii'))
  if (!isValidWebp) {
    return res.status(400).json({ error: 'Invalid cropped WebP photo.' })
  }

  const details = {}
  for (const field of optionalFields) {
    if (typeof body[field] !== 'string' || body[field].length > 200) {
      return res.status(400).json({ error: 'Check the candidate details and field lengths.' })
    }
    details[field] = body[field].trim()
  }

  const rawMarriageStatus = typeof body.maritalStatus === 'string'
    ? body.maritalStatus.trim()
    : (typeof body.marriageType === 'string' ? body.marriageType.trim() : '')
  const marriageStatus = rawMarriageStatus || 'Never Married'
  if (!MARRIAGE_STATUSES.includes(marriageStatus)) {
    return res.status(400).json({ error: 'Select a valid marriage status.' })
  }

  try {
    const id = randomUUID()
    const profile = await Profile.create({
      ...details,
      id: 'PRF-' + id,
      name,
      age,
      phone: phone.slice(-10),
      gender: body.gender,
      marriageType: marriageStatus,
      maritalStatus: marriageStatus,
      nakshatra: details.star,
      location: details.district,
      email: 'candidate.' + id + '@keralakalyans.internal',
      password: randomUUID(),
      photo: body.photo,
      status: 'approved',
      isApproved: true,
      approvedAt: new Date(),
      role: 'member'
    })
    return res.status(201).json({ id: profile.id })
  } catch {
    return res.status(500).json({ error: 'Could not save the candidate profile.' })
  }
}
