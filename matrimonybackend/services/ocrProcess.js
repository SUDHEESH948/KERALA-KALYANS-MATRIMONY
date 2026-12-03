import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const DEFAULT_OCR_HOST = '127.0.0.1'
const DEFAULT_OCR_PORT = 5001

function isPortOpen(host, port, timeoutMs = 800) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port })
    socket.setTimeout(timeoutMs)
    socket.once('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.once('timeout', () => {
      socket.destroy()
      resolve(false)
    })
    socket.once('error', () => {
      socket.destroy()
      resolve(false)
    })
  })
}

function resolvePythonExecutable(pythonDir) {
  const candidates = process.platform === 'win32'
    ? [path.join(pythonDir, '.venv', 'Scripts', 'python.exe'), 'python']
    : [path.join(pythonDir, '.venv', 'bin', 'python'), 'python3', 'python']

  return candidates.find((candidate) => !path.isAbsolute(candidate) || fs.existsSync(candidate))
}

/**
 * Starts the local Python OCR service alongside the Node backend when no
 * external OCR_SERVICE_URL is configured. Returns a cleanup callback.
 */
export function startOcrService() {
  if (process.env.RENDER === 'true' || process.env.OCR_SERVICE_URL?.trim()) {
    return () => {}
  }

  const pythonDir = path.resolve(__dirname, '../../python')
  const appPath = path.join(pythonDir, 'app.py')
  if (!fs.existsSync(appPath)) {
    console.warn(`[OCR] Skipped auto-start: ${appPath} not found.`)
    return () => {}
  }

  const host = process.env.OCR_HOST || DEFAULT_OCR_HOST
  const port = Number(process.env.OCR_PORT || DEFAULT_OCR_PORT)
  let child = null
  let stopped = false

  isPortOpen(host, port).then((alreadyRunning) => {
    if (stopped) return
    if (alreadyRunning) {
      console.log(`[OCR] Service already running on http://${host}:${port}`)
      return
    }

    const pythonBin = resolvePythonExecutable(pythonDir)
    console.log(`[OCR] Starting Python OCR service on http://${host}:${port}...`)

    child = spawn(pythonBin, ['app.py'], {
      cwd: pythonDir,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      env: {
        ...process.env,
        OCR_HOST: host,
        OCR_PORT: String(port)
      }
    })

    child.stdout.on('data', (chunk) => {
      const text = chunk.toString().trim()
      if (text) console.log(`[OCR] ${text}`)
    })

    child.stderr.on('data', (chunk) => {
      const text = chunk.toString().trim()
      if (text) console.log(`[OCR] ${text}`)
    })

    child.on('error', (err) => {
      console.error(`[OCR] Failed to start Python OCR service: ${err.message}`)
    })

    child.on('exit', (code, signal) => {
      if (!stopped && code !== 0) {
        console.warn(`[OCR] Python OCR service exited (code=${code}, signal=${signal}).`)
      }
      child = null
    })
  })

  return () => {
    stopped = true
    if (child && !child.killed) {
      child.kill()
      child = null
    }
  }
}
