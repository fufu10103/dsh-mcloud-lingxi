/**
 * 额度/权益读取的 TTL + 单飞缓存。
 *
 * 对话底部的额度条和设置卡片都会轮询 `/api/mcloud-lingxi/status`，而每次拉
 * `RHR135` 权益都要打一次上游；不快取的话，一条一分钟的轮询就会把上游打疼。
 * 这里按「凭据（authorization）」做 60 秒 TTL，并把同一 key 的并发请求合并成一次。
 * `force` 是给界面上的「刷新」按钮用的，绕过缓存。
 */

import { createHash } from 'node:crypto'

import { readTokenBenefit } from './wire.js'

function creditKeyOf(authorization) {
  return createHash('sha256').update(String(authorization ?? '')).digest('hex').slice(0, 32)
}

export function createCreditReader({ ttlMs = 60_000 } = {}) {
  /** key -> { at, value } */
  const cache = new Map()
  /** key -> Promise（单飞） */
  const inflight = new Map()

  async function read({ authorization, userId, signal, force = false } = {}) {
    const key = creditKeyOf(authorization)
    if (!force) {
      const hit = cache.get(key)
      if (hit !== undefined && Date.now() - hit.at < ttlMs) return hit.value
    }
    const running = inflight.get(key)
    if (running !== undefined) return running

    const task = (async () => {
      const value = await readTokenBenefit({ authorization, userId, signal })
      cache.set(key, { at: Date.now(), value })
      return value
    })()
    inflight.set(key, task)
    try {
      return await task
    } finally {
      inflight.delete(key)
    }
  }

  /** 丢掉某凭据的缓存（重新登录/令牌更新后调用）。 */
  function invalidate(authorization) {
    cache.delete(creditKeyOf(authorization))
  }

  return { read, invalidate }
}
