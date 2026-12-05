import express from 'express'
import {
  getInquiries,
  createInquiry,
  updateInquiryStatus,
  deleteInquiry
} from '../controllers/inquiryController.js'
import { requireSignedAdmin } from '../middleware/auth.js'

const router = express.Router()

router.get('/', requireSignedAdmin, getInquiries)
router.post('/', createInquiry)
router.patch('/:id/status', requireSignedAdmin, updateInquiryStatus)
router.delete('/:id', requireSignedAdmin, deleteInquiry)

export default router
