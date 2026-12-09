---
# Shared settings for the zditm-live agents that run on z.ai (GLM models).
# gh-aw takes the engine from the importing workflow, so each agent repeats this block:
#   engine:
#     id: claude
#     model: glm-5.4
#     fallback-models: [glm-5.3, glm-5.1]
#     env:
#       ANTHROPIC_BASE_URL: https://api.z.ai/api/anthropic
#       CLAUDE_CODE_MAX_RETRIES: "6"
# z.ai sometimes answers 529 (1305, overloaded) for one model at a time; the api-proxy then
# retries on the next model. The secret ANTHROPIC_API_KEY holds the z.ai key; the gh-aw api-proxy
# keeps it outside the agent sandbox and sends model calls only to api.z.ai.
network:
  allowed: ['api.z.ai']
---
