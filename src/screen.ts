import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
const execute = promisify(execFile)
export type Screen = { lines: string[]; truncated: boolean }
export type ScreenReader = (terminalId: string) => Promise<Screen>
export function orcaCli() {
  if (process.env.ORCA_CLI_PATH) return process.env.ORCA_CLI_PATH
  const resources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  return [resources && join(resources, 'bin', 'orca'), join(dirname(process.execPath), '..', 'Resources', 'bin', 'orca'),
    ...(process.platform === 'darwin' ? ['/Applications/Orca.app/Contents/Resources/bin/orca'] : [])]
    .find((path): path is string => !!path && existsSync(path)) ?? 'orca'
}
export const readScreen: ScreenReader = async terminalId => {
  const { stdout } = await execute(orcaCli(), ['terminal', 'read', '--terminal', terminalId, '--screen', '--json'],
    { encoding: 'utf8', timeout: 8000, maxBuffer: 2_000_000, windowsHide: true })
  const result = JSON.parse(stdout)
  const terminal = result.result?.terminal
  if (!result.ok || !terminal || !Array.isArray(terminal.tail) || !terminal.tail.every((line: unknown) => typeof line === 'string'))
    throw new Error(result.error?.message || 'Orca 현재 화면을 읽지 못했습니다.')
  return { lines: terminal.tail, truncated: terminal.truncated === true }
}
