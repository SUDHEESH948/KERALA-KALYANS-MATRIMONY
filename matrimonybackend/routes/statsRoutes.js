import express from 'express'
import {
  getStats,
  updateStats,
  purgeDummyData
} from '../controllers/statsController.js'
import { requireSignedAdmin } from '../middleware/auth.js'

const router = express.Router()

router.get('/', getStats)
router.put('/', requireSignedAdmin, updateStats)
router.post('/clean-dummy-data', requireSignedAdmin, purgeDummyData)

export default router
