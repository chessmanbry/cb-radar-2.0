import { Capacitor, CapacitorHttp } from '@capacitor/core'
import { normalizedBars } from './data'

const base = 'https://api.finmindtrade.com/api/v4/'
async function get(endpoint: string, params: Record<string,string>, token = '') {
  const headers: Record<string,string> = token ? { Authorization: 'Bearer ' + token } : {}
  const url = base + endpoint
  let result
  try {
    if (Capacitor.isNativePlatform()) {
      const response = await CapacitorHttp.get({url, params, headers, readTimeout: 25000, connectTimeout: 10000})
      result = response.data
    } else {
      const response = await fetch(url + '?' + new URLSearchParams(params), {
        headers, credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(25000),
      })
      result = await response.json()
    }
  } catch {
    throw new Error('連線失敗，請確認網路或稍後再試。')
  }
  if (result?.status !== 200 || !Array.isArray(result.data)) {
    throw new Error(token ? '查詢失敗，請核對 Sponsor 權限、憑證與查詢額度。' : '無法更新行情，請稍後重試。')
  }
  return result.data
}

export async function prices(code: string, end: string) {
  const start = new Date(end)
  start.setUTCFullYear(start.getUTCFullYear() - 1)
  const rows = await get('data', {dataset:'TaiwanStockPrice', data_id:code,
    start_date:start.toISOString().slice(0, 10), end_date:end})
  return normalizedBars(rows, code, end)
}

export async function branches(code: string, date: string, token: string) {
  return get('taiwan_stock_trading_daily_report', {data_id:code, date}, token)
}
