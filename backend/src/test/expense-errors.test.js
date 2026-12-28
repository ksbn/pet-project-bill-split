// A database failure must never show its details to the visitor
import { describe, it, expect, vi, beforeEach } from 'vitest'
import request from 'supertest'
import express from 'express'

const { fail } = vi.hoisted(() => ({
  fail: async () => { throw new Error('relation "expenses" violates constraint "secret_fkey"') },
}))
vi.mock('../services/expenses.js', () => ({
  addExpense: fail, getExpensesByGroup: fail, recalculateSplits: fail, deleteExpense: fail,
}))

import expenseRoutes from '../routes/expenses.js'

const app = express()
app.use(express.json())
app.use('/groups/:id/expenses', expenseRoutes)

beforeEach(() => {
  vi.restoreAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('expense errors', () => {
  it.each([
    ['post', '', { title: 'A', amount: 5, paid_by: 1 }, 'Failed to add expense'],
    ['get', '', undefined, 'Failed to fetch expenses'],
    ['post', '/recalculate', undefined, 'Failed to recalculate splits'],
    ['delete', '/5', undefined, 'Failed to delete expense'],
  ])('%s %s hides the details but logs them', async (method, path, body, message) => {
    const res = await request(app)[method](`/groups/1/expenses${path}`).send(body)
    expect(res.status).toBe(500)
    expect(res.body).toEqual({ error: message })
    expect(console.error).toHaveBeenCalledOnce()
  })
})
