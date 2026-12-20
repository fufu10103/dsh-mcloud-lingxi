/**
 * 模型模态判定。
 *
 * 上游模型目录对「视觉 / 多模态」没有稳定字段，所以这里用两路判断：
 * 1. 模型条目里可能的视觉开关字段；
 * 2. 模型代号 / 名称的特征（vision/vlm/多模态/视觉…，以及已知的多模态型号）。
 * 另外用户可以在 Config.visionModels 或偏好 modelVision 里显式覆盖。
 */

const MULTIMODAL_PATTERNS = [
  /vision|vlm|multimodal|视觉|图像|识图|多模态|跨模态|图文/i,
  // 已确认多模态：DeepSeek-V4.1-Flash（代码 huoshan_deepseek_v4_1_flash，名称 DeepSeek-V4.1-Flash）
  /v4[._-]?1[._-]?flash/i,
]

const VISION_FIELDS = [
  'enableVision', 'enableImageInput', 'enableImage', 'supportVision',
  'enableMultimodal', 'enablePicture', 'isVision', 'vision',
]

/** 代号/名称是否像多模态模型。 */
export function looksMultimodal(code, name) {
  const label = `${code ?? ''} ${name ?? ''}`
  return MULTIMODAL_PATTERNS.some((pattern) => pattern.test(label))
}

/** 模型条目里是否带「视觉开启」类字段。 */
export function visionFieldSupported(item) {
  if (!item || typeof item !== 'object') return false
  for (const key of VISION_FIELDS) {
    const value = item[key]
    if (value === true || value === 1 || value === '1' || value === 'true') return true
  }
  return false
}

/**
 * 按模型代号前缀推断「引擎/提供商」（上游没有 provider 字段，只能这样推）。
 * huoshan → 火山引擎；blian → 百炼；jiutian → 九天；其它未知返回空串。
 */
export function engineLabel(code) {
  const c = String(code ?? '').toLowerCase()
  if (c.startsWith('vlm_huoshan') || c.startsWith('huoshan')) return '火山引擎'
  if (c.startsWith('blian')) return '百炼'
  if (c.startsWith('jiutian')) return '九天'
  return ''
}
