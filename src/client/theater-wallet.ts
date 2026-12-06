export function studioUrl(action: '' | '/order' | '/media' | '/radio', practice: string, query = new URLSearchParams()): string {
  if (practice) query.set('practice',practice)
  return '/liangxiang/api/theater'+action+(query.size ? '?'+query : '')
}

// A quote must expose the last stick, including at a threshold such as 50,001.
export function studioAmount(n: number): string {
  if (n >= 10_000 && n % 10_000 === 0) return (n/10_000).toLocaleString('zh-CN')+' 万'
  return n.toLocaleString('zh-CN')
}

export function ticketTime(at: number): string {
  return new Intl.DateTimeFormat('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',
    hour12:false,timeZone:'Asia/Shanghai'}).format(at)
}
