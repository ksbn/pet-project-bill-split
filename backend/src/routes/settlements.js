import { Router } from 'express'
import { getSettlements, confirmSettlement, getConfirmedSettlements, undoSettlement } from '../services/settlements.js'
import { InputError, sendError } from '../utils/errors.js'

const router = Router({ mergeParams: true })

router.get('/', async (req, res) => {
  try {
    const settlements = await getSettlements(Number(req.params.id))
    res.json(settlements)
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Failed to calculate settlements' })
  }
})

router.post('/confirm', async (req, res) => {
  try {
    const { from_user_id, to_user_id, amount } = req.body ?? {}
    if (!Number.isInteger(from_user_id) || !Number.isInteger(to_user_id) || !amount) {
      throw new InputError('from_user_id, to_user_id and amount are required')
    }
    const confirmation = await confirmSettlement(
      Number(req.params.id),
      from_user_id,
      to_user_id,
      amount
    )
    res.status(201).json(confirmation)
  } catch (err) {
    sendError(res, err, 'Failed to confirm settlement')
  }
})

router.get('/confirmed', async (req, res) => {
  try {
    const confirmed = await getConfirmedSettlements(Number(req.params.id))
    res.json(confirmed)
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: 'Failed to fetch confirmed settlements' })
  }
})

router.delete('/confirmed/:confirmationId', async (req, res) => {
  try {
    const { confirmationId } = req.params
    if (!/^\d{1,9}$/.test(confirmationId)) throw new InputError('Payment not found', 404)
    res.json(await undoSettlement(Number(req.params.id), Number(confirmationId)))
  } catch (err) {
    sendError(res, err, 'Failed to undo payment')
  }
})

export default router
