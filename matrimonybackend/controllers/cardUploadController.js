import { randomUUID } from 'node:crypto'
import Profile from '../models/Profile.js'

const WEBP_PREFIX = 'data:image/webp;base64,'
const MAX_STORED_PHOTO_BYTES = 1_000_000
const OCR_TIMEOUT_MS = 60_000
const BULK_OCR_TIMEOUT_MS = 90_000
const MAX_BULK_FILES = 5
const optionalFields = ['height', 'religion', 'caste', 'star', 'fatherName', 'education', 'district']
const MARRIAGE_STATUSES = new Set([
  'Never Married',
  'Divorced',
  'Widowed',
  'Awaiting Divorce',
  'Separated',
  'Second Marriage'
])

function detectImageExtension(buffer, mimetype) {
  if (!Buffer.isBuffer(buffer)) return null
  if (mimetype === 'image/jpeg' && buffer.length >= 3 && buffer.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) {
    return 'jpg'
  }
  if (mimetype === 'image/png' && buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) {
    return 'png'
  }
  if (
    mimetype === 'image/webp' &&
    buffer.length >= 12 &&
    buffer.subarray(0, 4).equals(Buffer.from('RIFF', 'ascii')) &&
    buffer.subarray(8, 12).equals(Buffer.from('WEBP', 'ascii'))
  ) {
    return 'webp'
  }
  return null
}

function resolveOcrUrl(pathname) {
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

function attachClientAbort(req, res) {
  const controller = new AbortController()
  const onClose = () => {
    if (!res.writableEnded) controller.abort()
  }
  req.on('close', onClose)
  return {
    signal: controller.signal,
    cleanup: () => req.off('close', onClose)
  }
}

async function postToOcr({ url, form, timeoutMs, clientSignal, logPrefix, totalSizeKB }) {
  const requestStartMs = Date.now()
  const timeoutSignal = AbortSignal.timeout(timeoutMs)
  const ocrStartMs = Date.now()
  try {
    const response = await fetch(url, {
      method: 'POST',
      body: form,
      signal: AbortSignal.any([timeoutSignal, clientSignal])
    })
    const ocrMs = Date.now() - ocrStartMs
    const result = await response.json().catch(() => ({}))
    const totalMs = Date.now() - requestStartMs
    console.info(`[${logPrefix}] status=${response.status} sizeKB=${totalSizeKB} ocrMs=${ocrMs} totalMs=${totalMs}`)
    return { ok: response.ok, status: response.status, result }
  } catch (err) {
    const ocrMs = Date.now() - ocrStartMs
    const totalMs = Date.now() - requestStartMs
    if (clientSignal.aborted) {
      console.info(`[${logPrefix}] status=aborted sizeKB=${totalSizeKB} ocrMs=${ocrMs} totalMs=${totalMs}`)
      return { aborted: true }
    }
    const isTimeout = timeoutSignal.aborted || err?.name === 'TimeoutError'
    console.warn(
      `[${logPrefix}] status=${isTimeout ? 504 : 502} sizeKB=${totalSizeKB} ocrMs=${ocrMs} totalMs=${totalMs} reason=${err?.name || 'Error'}`
    )
    const timeoutSeconds = Math.round(timeoutMs / 1000)
    return {
      errorStatus: isTimeout ? 504 : 502,
      error: isTimeout
        ? `OCR extraction timed out after ${timeoutSeconds} seconds. Please retry or enter details manually.`
        : 'Unable to reach the OCR service. Check that it is running.'
    }
  }
}

function sendOcrResponse(res, outcome) {
  if (outcome.aborted) return
  if (outcome.error) {
    return res.status(outcome.errorStatus).json({ error: outcome.error })
  }
  if (outcome.status >= 500) {
    return res.status(502).json({ error: outcome.result.error || 'The OCR service could not process the card(s).' })
  }
  if (!outcome.ok) {
    return res.status(outcome.status).json({
      error: outcome.result.error || `The OCR service rejected the upload (HTTP ${outcome.status}).`
    })
  }
  return res.json(outcome.result)
}

export async function checkOcrHealth(_req, res) {
  const endpoint = resolveOcrUrl('/health')
  if (endpoint.error) return res.status(endpoint.errorStatus).json({ error: endpoint.error })
  try {
    const response = await fetch(endpoint.url, { signal: AbortSignal.timeout(15_000) })
    const data = await response.json().catch(() => ({}))
    return res.status(response.ok ? 200 : 502).json(data)
  } catch {
    return res.status(502).json({ status: 'unreachable' })
  }
}

export async function extractCandidateCard(req, res) {
  if (!req.file) return res.status(400).json({ error: 'Select a JPEG, PNG, or WEBP card.' })

  const { buffer, mimetype } = req.file
  const ext = detectImageExtension(buffer, mimetype)
  if (!ext) {
    return res.status(415).json({ error: 'Select a valid JPEG, PNG, or WEBP card.' })
  }

  const endpoint = resolveOcrUrl('/extract')
  if (endpoint.error) return res.status(endpoint.errorStatus).json({ error: endpoint.error })

  const form = new FormData()
  form.append('image', new Blob([buffer], { type: mimetype }), `card.${ext}`)

  const clientAbort = attachClientAbort(req, res)
  try {
    const outcome = await postToOcr({
      url: endpoint.url,
      form,
      timeoutMs: OCR_TIMEOUT_MS,
      clientSignal: clientAbort.signal,
      logPrefix: 'card-extract',
      totalSizeKB: Math.round(buffer.length / 1024)
    })
    return sendOcrResponse(res, outcome)
  } finally {
    clientAbort.cleanup()
  }
}

export async function extractCandidateCardsBulk(req, res) {
  const files = Array.isArray(req.files) ? req.files : []
  if (files.length === 0) {
    return res.status(400).json({ error: 'Select 1 to 5 JPEG, PNG, or WEBP cards.' })
  }
  if (files.length > MAX_BULK_FILES) {
    return res.status(400).json({ error: `You can upload a maximum of ${MAX_BULK_FILES} cards at a time.` })
  }

  const bulkEndpoint = resolveOcrUrl('/extract-bulk')
  if (bulkEndpoint.error) return res.status(bulkEndpoint.errorStatus).json({ error: bulkEndpoint.error })

  const prepared = []
  const form = new FormData()
  let totalBytes = 0
  for (let i = 0; i < files.length; i += 1) {
    const file = files[i]
    const ext = detectImageExtension(file.buffer, file.mimetype)
    if (!ext) {
      return res.status(415).json({ error: `Invalid image format for ${file.originalname || `file ${i + 1}`}. Use JPEG, PNG, or WEBP.` })
    }
    const filename = file.originalname || `card-${i + 1}.${ext}`
    prepared.push({ file, filename })
    totalBytes += file.buffer.length
    form.append('images', new Blob([file.buffer], { type: file.mimetype }), filename)
  }

  const clientAbort = attachClientAbort(req, res)
  try {
    const outcome = await postToOcr({
      url: bulkEndpoint.url,
      form,
      timeoutMs: BULK_OCR_TIMEOUT_MS,
      clientSignal: clientAbort.signal,
      logPrefix: 'card-extract-bulk',
      totalSizeKB: Math.round(totalBytes / 1024)
    })

    if (outcome.aborted) return

    // Fall back to /extract per card only if the running OCR service doesn't expose /extract-bulk yet.
    if (!outcome.error && (outcome.status === 404 || outcome.status === 405)) {
      const singleEndpoint = resolveOcrUrl('/extract')
      const items = []
      let succeeded = 0
      for (const { file, filename } of prepared) {
        const singleForm = new FormData()
        singleForm.append('image', new Blob([file.buffer], { type: file.mimetype }), filename)
        const singleOutcome = await postToOcr({
          url: singleEndpoint.url,
          form: singleForm,
          timeoutMs: OCR_TIMEOUT_MS,
          clientSignal: clientAbort.signal,
          logPrefix: 'card-extract-fallback',
          totalSizeKB: Math.round(file.buffer.length / 1024)
        })
        if (singleOutcome.aborted) return
        if (singleOutcome.ok) {
          succeeded += 1
          items.push({
            filename,
            status: 'success',
            data: singleOutcome.result.data || {},
            photo: singleOutcome.result.photo || null,
            missingFields: singleOutcome.result.missingFields || []
          })
        } else {
          items.push({
            filename,
            status: 'error',
            error: singleOutcome.error || singleOutcome.result?.error || `OCR failed (HTTP ${singleOutcome.status}).`
          })
        }
      }
      return res.json({ total: items.length, succeeded, failed: items.length - succeeded, items })
    }

    return sendOcrResponse(res, outcome)
  } finally {
    clientAbort.cleanup()
  }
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
  if (!MARRIAGE_STATUSES.has(marriageStatus)) {
    return res.status(400).json({ error: 'Select a valid marriage status.' })
  }

  const rawAdditionalPhones = Array.isArray(body.additionalPhones)
    ? body.additionalPhones
    : []
  const cleanedAdditionalPhones = []
  for (const item of rawAdditionalPhones.slice(0, 10)) {
    const cleaned = typeof item === 'string' ? item.replace(/[\s()-]/g, '') : ''
    if (!cleaned) continue
    if (!/^(?:\+91)?[6-9]\d{9}$/.test(cleaned)) {
      return res.status(400).json({ error: 'Each additional phone number must be a valid Indian mobile number.' })
    }
    cleanedAdditionalPhones.push(cleaned.slice(-10))
  }
  const secondaryPhone =
    typeof body.secondaryPhone === 'string' && body.secondaryPhone.trim()
      ? body.secondaryPhone.replace(/[\s()-]/g, '').slice(-10)
      : (cleanedAdditionalPhones[0] || '')

  try {
    const id = randomUUID()
    const profile = await Profile.create({
      ...details,
      id: 'PRF-' + id,
      name,
      age,
      phone: phone.slice(-10),
      secondaryPhone,
      additionalPhones: cleanedAdditionalPhones,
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
