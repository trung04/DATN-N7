"""Shared response metadata expected by the existing web adapter."""
def complete_chat_envelope(result):
    output=dict(result)
    # A dependency failure is degraded, even when represented as HTTP 200 by
    # the chat workflow. A validated successful preview is not a degraded plan.
    output.setdefault('degraded',output.get('status')=='temporarily_unavailable')
    output.setdefault('message_source','workflow')
    if type(output['degraded']) is not bool:
        raise ValueError('Invalid chat degradation flag')
    if output['message_source'] not in ('gemini','workflow','template','template_fallback'):
        raise ValueError('Invalid chat presentation source')
    return output
