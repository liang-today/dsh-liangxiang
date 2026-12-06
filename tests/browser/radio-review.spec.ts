import { test, expect } from '@playwright/test'
import { DatabaseSync } from 'node:sqlite'
import { RadioEditions, radioTimes } from '../../src/backend/radio-editions.ts'
import { startRadioReviewWeb } from '../../src/backend/radio-review.ts'

test('the private review form selects an original and withdraws it in an actual browser', async ({page}) => {
  const day = '2027-01-31'
  const {cutoff} = radioTimes(day)
  let now = cutoff - 1
  const db = new DatabaseSync(':memory:')
  const desk = new RadioEditions(db, () => now)
  const web = await startRadioReviewWeb(desk, 0, true)
  try {
    for (const [index, message] of ['原稿一', '原稿二'].entries()) {
      desk.submit('test-owner', {action:'submit', edition:true, day, request_id:'original-'+index,
        nickname:'鱼', message, price:50_000}, 100_000, 50_000)
    }
    now = cutoff + 15 * 60_000
    await page.goto(web.entry)
    await expect(page.getByText('演练时钟 · 北京时间 22:15')).toBeVisible()
    const item = page.getByRole('listitem').filter({hasText:'原稿二'})
    await item.getByRole('button', {name:'选这份'}).click()
    await expect(page.getByText('主理人已选 #2')).toBeVisible()
    expect(desk.review(day).choice).toBe(2)
    await page.getByRole('button', {name:'撤下本期'}).click()
    await expect(page.getByText('主理人或作者已撤下')).toBeVisible()
    expect(desk.review(day).choice).toBeNull()
    expect(desk.review(day).candidates.map(c => c.message)).toEqual(['原稿一', '原稿二'])
  } finally {
    await web.close()
    db.close()
  }
})
