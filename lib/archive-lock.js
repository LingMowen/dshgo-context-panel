// Short filesystem leases for numeric archives. No dependency on a host profile.
import { open, unlink } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'

async function owner(path) {
  let file
  try {
    file = await open(path, 'r')
    const buffer = Buffer.alloc(1024)
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0)
    return JSON.parse(buffer.toString('utf8', 0, bytesRead))
  } catch { return null } finally { await file?.close() }
}
function dead(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false
  try { process.kill(pid, 0); return false } catch (error) { return error.code === 'ESRCH' }
}

export async function acquireArchiveLock(path) {
  const lockPath = path + '.lock'
  const deadline = Date.now() + 4000
  while (true) {
    let file
    try {
      file = await open(lockPath, 'wx', 0o600)
      const token = randomUUID()
      await file.writeFile(JSON.stringify({ pid: process.pid, token }))
      await file.sync()
      return async () => {
        await file.close()
        if ((await owner(lockPath))?.token === token) await unlink(lockPath).catch(() => {})
      }
    } catch (error) {
      if (file) { await file.close(); await unlink(lockPath).catch(() => {}); throw error }
      if (error.code !== 'EEXIST') throw error
      const previous = await owner(lockPath)
      // Never reclaim locks automatically: checking ownership then unlinking
      // cannot be atomic, and another writer may already have replaced the file.
      if (previous?.token && dead(previous.pid)) {
        throw Object.assign(new Error('archive lock is abandoned; stop archive writers before removing its .lock file'), { code: 'ARCHIVE_ABANDONED' })
      }
      if (Date.now() >= deadline) throw Object.assign(new Error('archive writer remains busy'), { code: 'ARCHIVE_BUSY' })
      await delay(25)
    }
  }
}
