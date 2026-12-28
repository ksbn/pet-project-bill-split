import { Router } from 'express'
import { addExpense, getExpensesByGroup, recalculateSplits, deleteExpense } from '../services/expenses.js'
import { InputError, sendError } from '../utils/errors.js'

const router = Router({ mergeParams: true })

router.post('/', async (req, res) => {
  try {
    const { paid_by, title, amount, splits } = req.body ?? {}
    if (!paid_by || !title || amount === undefined || amount === null || amount === '') {
      throw new InputError('paid_by, title and amount are required')
    }
    if (typeof title !== 'string' || !title.trim() || title.length > 200) {
      throw new InputError('Title must be text of up to 200 characters')
    }
    const expense = await addExpense(
      Number(req.params.id),
      Number(paid_by),
      title,
      amount,
      splits ?? null
    )
    res.status(201).json(expense)
  } catch (err) {
    sendError(res, err, 'Failed to add expense')
  }
})

router.get('/', async (req, res) => {
  try {
    res.json(await getExpensesByGroup(Number(req.params.id)))
  } catch (err) {
    sendError(res, err, 'Failed to fetch expenses')
  }
})

router.post('/recalculate', async (req, res) => {
  try {
    res.json(await recalculateSplits(Number(req.params.id)))
  } catch (err) {
    sendError(res, err, 'Failed to recalculate splits')
  }
})

router.delete('/:expenseId', async (req, res) => {
  try {
    const { expenseId } = req.params
    if (!/^\d{1,9}$/.test(expenseId)) throw new InputError('Expense not found', 404)
    res.json(await deleteExpense(Number(expenseId), Number(req.params.id)))
  } catch (err) {
    sendError(res, err, 'Failed to delete expense')
  }
})

export default router
