import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parse } from 'smol-toml'

// Match MDUI's DeepSeek adapter without copying any credentials into this project.
export function modelKey(dir = process.env.PPTGEN_CONFIG_DIR || join(homedir(), 'code/pptgen/config')) {
  const explicit = process.env.DEEPSEEK_API_KEY?.trim()
  if (explicit) return explicit
  const config: Record<string, unknown> = {}
  for (const name of ['config.toml', 'config.local.toml']) {
    const file = join(dir, name)
    if (!existsSync(file)) continue
    try {
      const llm = parse(readFileSync(file, 'utf8')).llm
      if (llm && typeof llm === 'object') Object.assign(config, llm)
    } catch {
      // Parser output may contain source lines with the API key.
      console.warn('无法解析模型配置文件 ' + name)
      return ''
    }
  }
  if (config.base_url !== 'https://api.deepseek.com' && config.base_url !== 'https://api.deepseek.com/v1')
    return ''
  return typeof config.api_key === 'string' ? config.api_key.trim() : ''
}
