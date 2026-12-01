// Host-managed lifetime; literal text, no interpolation of user-configured values.
export function registerPrompts(ctx, config) {
  if (![config.promptPrefix, config.promptSuffix].some((text) => text?.trim())) return
  ctx.inject(['systemPrompt'], (sctx) => {
    for (const [key, order] of [['promptPrefix', 'DEPLOYMENT_PERSONA_PREFIX'], ['promptSuffix', 'DEPLOYMENT_PERSONA_SUFFIX']]) {
      if (!config[key]?.trim()) continue
      sctx.systemPrompt.section({ name: `dshgo-context-panel:${key}`, order: sctx.systemPrompt.getSectionOrder(order), interpolate: false, text: () => config[key] })
    }
  })
}
