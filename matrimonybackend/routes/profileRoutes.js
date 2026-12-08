import express from 'express'
import multer from 'multer'
import { checkOcrHealth, extractCandidateCard, extractCandidateCardsBulk, saveCandidateCard } from '../controllers/cardUploadController.js'
import {
  getProfiles,
  getMembershipStatus,
  getProfileById,
  createProfile,
  updateProfile,
  toggleVerifyProfile,
  approveProfile,
  rejectProfile,
  resendApprovalEmail,
  deleteProfile,
  seedSampleMatches,
  bulkImportProfiles,
  uploadBiodataPdf
} from '../controllers/profileController.js'
import { requireSignedAdmin, requireSignedSession } from '../middleware/auth.js'

const router = express.Router()
const ALLOWED_CARD_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const uploadCard = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 1_000_000, files: 1, fields: 0 },
  fileFilter: (_req, file, cb) => {
    cb(null, ALLOWED_CARD_MIMES.has(file.mimetype))
  }
}).single('image')

const uploadCardsBulk = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 1_000_000, files: 5, fields: 0 },
  fileFilter: (_req, file, cb) => {
    cb(null, ALLOWED_CARD_MIMES.has(file.mimetype))
  }
}).array('images', 5)

function requireCardAdmin(req, res, next) {
  const header = req.headers.authorization || req.headers['x-auth-token']
  if (header?.replace(/^Bearer /, '').startsWith('adm_token_')) {
    return res.status(401).json({ error: 'Sign in again to upload candidate cards.' })
  }
  return requireSignedAdmin(req, res, next)
}

router.get('/', getProfiles)
router.get('/admin', requireSignedAdmin, getProfiles)
router.get('/membership-status', requireSignedSession, getMembershipStatus)
router.get('/:id', requireSignedSession, getProfileById)
router.post('/', createProfile)
router.post('/seed-sample-matches', requireSignedAdmin, seedSampleMatches)
router.post('/bulk-import', requireSignedAdmin, bulkImportProfiles)
router.post('/upload-pdf', requireSignedAdmin, uploadBiodataPdf)
router.get('/card-health', requireCardAdmin, checkOcrHealth)
router.post('/card-extract', requireCardAdmin, (req, res, next) => {
  uploadCard(req, res, (error) => {
    if (error?.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'Maximum card size is 1 MB.' })
    }
    if (error) return res.status(400).json({ error: 'Upload one JPEG, PNG, or WEBP image in the image field.' })
    return next()
  })
}, extractCandidateCard)
router.post('/card-extract-bulk', requireCardAdmin, (req, res, next) => {
  uploadCardsBulk(req, res, (error) => {
    if (error?.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'Each card image must be 1 MB or smaller.' })
    }
    if (error?.code === 'LIMIT_FILE_COUNT' || error?.code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({ error: 'Upload 1 to 5 JPEG, PNG, or WEBP images in the images field.' })
    }
    if (error) return res.status(400).json({ error: 'Invalid bulk card upload.' })
    return next()
  })
}, extractCandidateCardsBulk)
router.post('/card-save', requireCardAdmin, saveCandidateCard)

// Admin managed routes (with role-based access control)
router.put('/:id', requireSignedAdmin, updateProfile)
router.patch('/:id/verify', requireSignedAdmin, toggleVerifyProfile)
router.patch('/:id/approve', requireSignedAdmin, approveProfile)
router.patch('/:id/reject', requireSignedAdmin, rejectProfile)
router.post('/:id/resend-approval', requireSignedAdmin, resendApprovalEmail)
router.delete('/:id', requireSignedAdmin, deleteProfile)

export default router
