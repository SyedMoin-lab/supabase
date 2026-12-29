import { safeSql } from '@supabase/pg-meta'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mockAnimationsApi } from 'jsdom-testing-mocks'
import { HttpResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { TriggerSheet } from './TriggerSheet'
import type { PostgresTrigger } from './TriggersList/TriggerList.utils'
import { createMockAuthContext } from '@/tests/lib/auth-helpers'
import { customRender } from '@/tests/lib/custom-render'
import { addAPIMock } from '@/tests/lib/msw'
import { createMockProfileContext } from '@/tests/lib/profile-helpers'
import { mockProjectGrantContext } from '@/tests/lib/project-grant-mocks'

mockAnimationsApi()

const TRIGGER: PostgresTrigger = {
  id: 1,
  table_id: 10,
  enabled_mode: 'ORIGIN',
  name: 'on_order_paid',
  schema: 'public',
  table: 'orders',
  activation: 'AFTER',
  orientation: 'ROW',
  events: [safeSql`UPDATE`],
  condition: safeSql`(new.status = 'paid'::text)`,
  function_schema: 'public',
  function_name: 'notify',
  function_args: [safeSql`orders`, safeSql`it's paid`],
}

const createdSql: string[] = []

const duplicateTrigger = async () => {
  const onClose = vi.fn()
  customRender(
    <TriggerSheet open isDuplicatingTrigger selectedTrigger={TRIGGER} onClose={onClose} />,
    { profileContext: createMockProfileContext(), authContext: createMockAuthContext() }
  )
  // The form is filled from the original trigger once the tables have loaded
  expect(await screen.findByDisplayValue(TRIGGER.name)).toBeEnabled()
  return { onClose }
}

const createTrigger = async (onClose: () => void) => {
  fireEvent.click(screen.getByText('Create'))
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
}

describe('TriggerSheet: duplicate trigger', () => {
  beforeEach(() => {
    createdSql.length = 0
    mockProjectGrantContext({ ref: 'default' })
    addAPIMock({
      method: 'post',
      path: '/platform/pg-meta/:ref/query',
      response: async ({ request }) => {
        const key = new URL(request.url).searchParams.get('key') ?? ''
        if (key.startsWith('tables')) {
          return HttpResponse.json([{ id: 10, schema: 'public', name: 'orders' }])
        }
        if (key === 'database-functions') {
          return HttpResponse.json([
            { id: 20, schema: 'public', name: 'audit', return_type: 'trigger' },
          ])
        }
        if (key === 'trigger-create') {
          const { query } = (await request.json()) as { query: string }
          createdSql.push(query)
        }
        return HttpResponse.json([])
      },
    })
  })

  it('keeps the condition and the function arguments', async () => {
    const { onClose } = await duplicateTrigger()
    await createTrigger(onClose)

    expect(createdSql).toEqual([
      `create trigger on_order_paid AFTER UPDATE on public.orders for each ROW when ((new.status = 'paid'::text)) execute function public.notify('orders','it''s paid');`,
    ])
  })

  it('drops the arguments when another function is selected', async () => {
    const { onClose } = await duplicateTrigger()
    await userEvent.click(screen.getByText('Change function'))
    await userEvent.click(await screen.findByText('audit'))
    await createTrigger(onClose)

    expect(createdSql).toEqual([
      `create trigger on_order_paid AFTER UPDATE on public.orders for each ROW when ((new.status = 'paid'::text)) execute function public.audit();`,
    ])
  })
})
