import { fileURLToPath } from 'node:url'
import { expect, test, type Locator, type Page } from '@playwright/test'
import catalog from '../../src/backend/theater-catalog.json' with {type:'json'}
import { LEGACY_PROGRAMS, type TheaterTicket } from '../../src/shared/theater.ts'
import { bootInstalledLiangxiang, openPanel } from './helpers.ts'

async function openDesk(page: Page, section: 'film' | 'radio' = 'film') {
  await bootInstalledLiangxiang(page)
  const panel = await openPanel(page)
  await panel.locator('[data-liangxiang-market-entry]').click()
  const market = page.locator('[data-liangxiang-market-dialog]')
  const entry = market.locator(`[data-liangxiang-theater-entry=${section}]`)
  const [sound,close] = await Promise.all([panel.getByRole('button',{name:/^声音/}),panel.getByRole('button',{name:'关闭面板'})].map(b=>b.boundingBox()))
  expect(sound!.y).toBeCloseTo(close!.y,0)
  await entry.focus(); await entry.press('Enter')
  return {desk:page.getByRole('dialog',{name:'点映 & 请愿'}),entry}
}
const layout = (desk:Locator) => Promise.all([desk,desk.locator('.stage'),desk.locator('.actions'),desk.locator('.foot')].map(el=>el.boundingBox()))
const clip = fileURLToPath(new URL('../fixtures/theater-cue.webm',import.meta.url))

test('shows the cutoff, keeps original whitespace, and takes additional entries on one reservation',async({page})=>{
  const entries:{id:string;number:number;nickname:string;message:string;status:'pending'}[]=[]
  const cutoff=Date.parse('2027-02-01T22:00:00+08:00')
  const wallet=()=>({catalog,funding:'community',practices:[{id:'trial',label:'测试钱包'}],balance:entries.length?0:50_000,prices:{film:20_000,radio:50_000},tickets:[],server_time:cutoff-1,
    radio:{day:'2027-02-01',editor:false,queue:[],live:null,own:entries.at(-1)??null,used:false,paid:0,held:entries.length?50_000:0,
      round:{cutoff_at:cutoff,air_at:cutoff+7_200_000,open:true,submissions:entries,...(entries.length?{quote:50_000}:{})}}})
  await page.route('**/liangxiang/api/theater',route=>route.fulfill({json:wallet()}))
  await page.route('**/liangxiang/api/theater/radio',async route=>{
    const {nickname,message,edition}=route.request().postDataJSON()
    expect(edition).toBe(true)
    entries.push({id:'original-'+entries.length,number:entries.length+1,nickname,message,status:'pending'})
    await route.fulfill({json:wallet()})
  })
  const {desk}=await openDesk(page,'radio')
  await expect(desk.getByRole('button',{name:'请愿上梁小号'})).toHaveAttribute('aria-pressed','true')
  await expect(desk).toContainText('22 点截稿')
  await expect(desk).toContainText('入选后，你的昵称和原文会在次日零点向全社区播出，展示一天。')
  const name=desk.getByRole('textbox',{name:'昵称'}),message=desk.getByRole('textbox',{name:'广播内容'})
  await expect(desk.getByRole('combobox',{name:'试玩钱包'})).toHaveCount(0)
  await expect(desk).toContainText('可用香火')
  await expect(desk).not.toContainText('试演')
  await expect(name).toHaveValue('')
  await expect(message).toHaveValue('')
  await expect(name).toHaveAttribute('placeholder','你的昵称')
  await expect(message).toHaveAttribute('placeholder','梁小号广播内容')
  const placeholders=desk.locator('.radio-fields input:placeholder-shown')
  const preview=desk.getByLabel('播出预览')
  await expect(placeholders).toHaveCount(2)
  await expect(preview).toHaveCount(0)
  await expect(desk).not.toContainText('请填写昵称和要广播的文字')
  await name.fill(' 鱼 ')
  await expect(placeholders).toHaveCount(1)
  await expect(preview).toHaveCount(0)
  await message.fill(' e\u0301  来啦 ')
  await expect(placeholders).toHaveCount(0)
  expect(await preview.locator('.radio-original').textContent()).toBe(' 鱼 ： e\u0301  来啦 ')
  await desk.getByRole('button',{name:/炷并送审/}).click()
  await expect(desk.getByRole('button',{name:'撤回此稿'})).toHaveCount(1)
  expect(entries[0]!.message).toBe(' e\u0301  来啦 ')
  await expect(placeholders).toHaveCount(1)
  await expect(preview).toHaveCount(0)
  await message.fill('再来一份')
  await desk.getByRole('button',{name:'再投一份原稿'}).click()
  await expect(desk.getByRole('button',{name:'撤回此稿'})).toHaveCount(2)
  await expect(desk).toContainText('已预留 5 万 炷')
})

test('failed submissions show a user-facing receipt message', async ({page})=>{
  await page.route('**/liangxiang/api/theater',route=>route.fulfill({json:{catalog,funding:'community',
    balance:100_000,server_time:Date.parse('2027-02-01T12:00:00+08:00'),prices:{film:20_000,radio:50_000},tickets:[],radio:{day:'2027-02-01',editor:false,
      queue:[],live:null,own:null,used:false,paid:0,held:0}}}))
  await page.route('**/liangxiang/api/theater/radio',route=>route.fulfill({status:503,json:{error:'private-diagnostic-fixture'}}))
  const {desk}=await openDesk(page,'radio')
  await desk.getByRole('textbox',{name:'昵称'}).fill('小鱼')
  await desk.getByRole('textbox',{name:'广播内容'}).fill('明天见')
  await desk.getByRole('button',{name:/炷并送审/}).click()
  await expect(desk.getByRole('status')).toHaveText('暂未收到回执，请稍后重试。')
  await expect(desk).not.toContainText('private-diagnostic-fixture')
})

test('browsing the first and last films fetches no MP4, and an unplayable purchase cannot debit the wallet', async ({page}) => {
  let orders = 0, media = 0
  if ((page.viewportSize()?.width ?? 1000) <= 500) await page.setViewportSize({width:320,height:640})
  await page.route('**/liangxiang/api/theater',r=>r.fulfill({json:{catalog,balance:100_000_000,tickets:[]}}))
  await page.route('**/liangxiang/api/theater/media?*',r=>{media++;return r.fulfill({status:503})})
  await page.route('**/liangxiang/api/theater/order',r=>{orders++;return r.fulfill({status:409})})
  const {desk,entry} = await openDesk(page)
  const cards = desk.locator('.shows button')
  await expect(cards).toHaveCount(6)
  expect(await cards.evaluateAll(nodes=>new Set(nodes.map(n=>n.getBoundingClientRect().x)).size)).toBe(page.viewportSize()!.width<410?1:2)
  const stageTitle = desk.locator('.film-cover strong')
  await expect(desk.locator('.actions').getByRole('combobox')).toHaveCount(0)
  await expect(desk.locator('.actions').getByRole('button')).toHaveCount(2)
  await cards.last().click()
  await expect(stageTitle).toHaveText(catalog.programs.at(-1)!.name)
  await cards.first().focus()
  await cards.first().press('Enter')
  await expect(stageTitle).toHaveText(catalog.programs[0]!.name)
  expect(media).toBe(0)
  expect(orders).toBe(0)
  await desk.getByRole('button',{name:/确认点这场/}).click()
  await expect(desk.getByRole('status')).toContainText('影片暂时无法播放')
  await desk.getByRole('button',{name:'重试播放或核对回执'}).click()
  await expect.poll(()=>media).toBe(2)
  expect(orders).toBe(0)
  expect(await desk.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true)
  await page.keyboard.press('Escape')
  await expect(desk).toBeHidden();await expect(entry).toBeFocused()
})

test('program cards, archived tickets and purchase retries share one stable stage with seven films', async ({page}) => {
  if ((page.viewportSize()?.width ?? 1000) <= 500) await page.setViewportSize({width:320,height:640})
  const extra={...catalog.programs[0]!,id:'extra',name:'第七场'}, current={...catalog,programs:[...catalog.programs,extra]}
  const first = catalog.programs[0]!, sixth=catalog.programs[5]!, old=LEGACY_PROGRAMS[1]
  const tickets:TheaterTicket[]=[{program:old.id,version:old.sha256,paid:10,at:1,id:'old-stub'}]
  const wallet=()=>({balance:100_000_000-tickets.reduce((n,t)=>n+t.paid,0),tickets,catalog:current,editions:[old]})
  const orders:string[]=[], films:string[]=[]
  await page.route('**/liangxiang/api/theater',r=>r.fulfill({json:wallet()}))
  await page.route('**/liangxiang/api/theater/media?*',r=>{
    const q=new URL(r.request().url()).searchParams;films.push(q.get('id')+'@'+q.get('version'))
    return r.fulfill({contentType:'video/webm',path:clip})
  })
  await page.route('**/liangxiang/api/theater/order',r=>{
    const body=r.request().postDataJSON();orders.push(body.request_id)
    if (orders.length===1) {
      tickets.push({program:first.id,version:first.sha256,paid:first.price,at:2,id:'01234567-test-ticket'})
      return r.abort()
    }
    return r.fulfill({json:wallet()})
  })
  const {desk}=await openDesk(page)
  const cards=desk.locator('.shows button'), stageTitle=desk.locator('.film-cover strong')
  await expect(cards).toHaveCount(7)
  const initial=await layout(desk)
  await desk.getByRole('button',{name:'请愿上梁小号'}).click()
  await expect(desk.getByRole('region',{name:'梁小号投稿'})).toBeVisible()
  expect(await desk.boundingBox()).toEqual(initial[0])
  await desk.getByRole('button',{name:'节目点映'}).click()
  await cards.filter({hasText:sixth.name}).click()
  await expect(stageTitle).toHaveText(sixth.name)
  await cards.last().click()
  await expect(stageTitle).toHaveText(extra.name)
  await cards.first().click()
  await expect(stageTitle).toHaveText(first.name)
  expect(films).toHaveLength(0)
  expect(orders).toHaveLength(0)
  await desk.getByRole('button',{name:'看引子'}).click()
  await expect(desk.getByRole('status')).toHaveText('引子放完了')
  expect(orders).toHaveLength(0)
  await desk.getByRole('button',{name:/确认点这场/}).click()
  await expect(desk.getByRole('status')).toContainText('回执待确认')
  await desk.getByRole('button',{name:'重试播放或核对回执'}).click()
  await expect(desk.getByRole('status')).toHaveText('谢幕')
  await expect(cards.first()).toHaveAttribute('aria-pressed','true')
  await expect(desk.locator('.stage video')).toHaveAttribute('aria-label',first.name)
  expect(new Set(orders).size).toBe(1);expect(orders).toHaveLength(2)
  expect(films).toEqual([first.id+'@'+first.sha256])
  expect(await layout(desk)).toEqual(initial)
  await desk.getByRole('button',{name:/我的票根/}).click()
  await desk.getByRole('button',{name:new RegExp(old.name)}).click()
  await expect(desk.locator('.foot')).toContainText('已付 10 炷')
  await desk.getByRole('button',{name:'凭票重看'}).click()
  await expect(desk.getByRole('status')).toHaveText('谢幕')
  expect(films.at(-1)).toBe(old.id+'@'+old.sha256);expect(orders).toHaveLength(2)
})


test('switching programs while a purchase is preparing cancels the old media before any charge', async ({page}) => {
  const first = catalog.programs[0]!, last = catalog.programs.at(-1)!
  let orders = 0
  let releaseFirst!: () => void
  const held = new Promise<void>(resolve => { releaseFirst = resolve })
  const mediaId = (url: string) => new URL(url).searchParams.get('id')
  await page.route('**/liangxiang/api/theater',route => route.fulfill({json:{catalog,balance:100_000_000,tickets:[]}}))
  await page.route('**/liangxiang/api/theater/media?*', async route => {
    if (mediaId(route.request().url()) === first.id) await held
    await route.fulfill({contentType:'video/webm',path:clip})
  })
  await page.route('**/liangxiang/api/theater/order',route => { orders++; return route.fulfill({status:409}) })
  const {desk} = await openDesk(page)
  const pending = page.waitForRequest(req => mediaId(req.url()) === first.id)
  try {
    await desk.getByRole('button',{name:/确认点这场/}).click()
    await pending
    await desk.locator('.shows button').last().click()
    await expect(desk.locator('.film-cover strong')).toHaveText(last.name)
  } finally {
    releaseFirst()
  }
  await desk.getByRole('button',{name:'看引子'}).click()
  await expect(desk.getByRole('status')).toHaveText('引子放完了')
  await expect(desk.locator('video')).toHaveAttribute('aria-label',last.name)
  expect(orders).toBe(0)
})

test('decode failure and browser playback refusal leave the real purchase action unsent', async ({page}) => {
  let corrupt = true, orders = 0
  await page.route('**/liangxiang/api/theater',r=>r.fulfill({json:{catalog,balance:100_000,tickets:[]}}))
  await page.route('**/liangxiang/api/theater/media?*',r=>corrupt ? r.fulfill({contentType:'video/mp4',body:'unplayable'}) :
    r.fulfill({contentType:'video/webm',path:clip}))
  await page.route('**/liangxiang/api/theater/order',r=>{orders++;return r.fulfill({status:409})})
  const {desk}=await openDesk(page)
  await desk.getByRole('button',{name:/确认点这场/}).click()
  await expect(desk.getByRole('status')).toContainText('影片暂时无法播放')
  corrupt = false
  await desk.locator('video').evaluate((node:HTMLVideoElement)=>{
    node.play=()=>Promise.reject(new DOMException('Gesture required','NotAllowedError'))
  })
  await desk.getByRole('button',{name:'重试播放或核对回执'}).click()
  await expect(desk.getByRole('status')).toContainText('已备片，请再点播放')
  expect(orders).toBe(0)
})

test('an open library gains new programs by itself without moving the player or loading any media',async ({page})=>{
  let available=catalog, media=0
  await page.route('**/liangxiang/api/theater',r=>r.fulfill({json:{catalog:available,balance:100_001,tickets:[],server_time:Date.now(),prices:{film:20_000,radio:50_001}}}))
  await page.route('**/liangxiang/api/theater/media?*',r=>{media++;return r.abort()})
  const {desk}=await openDesk(page)
  const cards=desk.locator('.shows button')
  await expect(cards).toHaveCount(6)
  await expect(cards.first()).toHaveAttribute('aria-pressed','true')
  const before=await layout(desk)
  available={revision:catalog.revision+1,programs:[{...catalog.programs[0]!,id:'seventh',name:'第七场'},...catalog.programs]}
  await expect(cards).toHaveCount(7,{timeout:12_000})
  expect(await layout(desk)).toEqual(before)
  await expect(cards.nth(1)).toHaveAttribute('aria-pressed','true')
  expect(await desk.locator('.shows').evaluate(e=>e.scrollHeight>e.clientHeight)).toBe(true)
  await cards.last().click();await cards.first().click()
  await expect(desk.locator('.stage')).toContainText('第七场')
  expect(media).toBe(0)
})

test('a receipt expires in the open dialog and renewing it requires an explicit new purchase',async ({page})=>{
  const first=catalog.programs[0]!, at=Date.now(), ticket={program:first.id,version:first.sha256,paid:20_000,at:at-86_400_000+3000,id:'first-seat',expires_at:at+3000}
  const tickets=[ticket], orders:string[]=[]
  const wallet=()=>({catalog,balance:tickets.length===1?100_001:80_001,tickets,prices:{film:20_000,radio:tickets.length===1?50_001:50_000},server_time:Date.now()})
  await page.route('**/liangxiang/api/theater',r=>{
    // Start the window when the first page read arrives, independently of DSH startup time.
    if (!orders.length && ticket.at===at-86_400_000+3000) {ticket.at=Date.now()-86_400_000+2500;ticket.expires_at=ticket.at+86_400_000}
    return r.fulfill({json:wallet()})
  })
  await page.route('**/liangxiang/api/theater/media?*',r=>r.fulfill({contentType:'video/webm',path:clip}))
  await page.route('**/liangxiang/api/theater/order',r=>{
    const data=r.request().postDataJSON()
    expect(data.price).toBe(20_000);orders.push(data.request_id)
    const now=Date.now();tickets.push({...ticket,id:'renewed-seat',at:now,expires_at:now+86_400_000})
    return r.fulfill({json:wallet()})
  })
  const {desk}=await openDesk(page)
  await expect(desk.getByRole('button',{name:'凭票重看'})).toBeVisible()
  const renew=desk.getByRole('button',{name:/重新购票/})
  await expect(renew).toBeVisible()
  expect(orders).toHaveLength(0)
  await renew.click()
  await expect(desk.getByRole('button',{name:/我的票根 · 2/})).toBeVisible()
  await desk.getByRole('button',{name:'凭票重看'}).click()
  expect(orders).toHaveLength(1)
})
