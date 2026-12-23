import type { ReactNode } from 'react'

function inlineText(text: string): ReactNode[] {
  return text.split(/(\*\*[^*\n]+\*\*)/g).map((part, index) =>
    part.startsWith('**') && part.endsWith('**')
      ? <strong key={index} className="font-semibold">{part.slice(2, -2)}</strong>
      : part,
  )
}

/** Limited Markdown as React text nodes: never renders untrusted HTML. */
export function ChatResponse({ text }: { text: string }) {
  const blocks = text.replace(/\r\n/g, '\n')
    .replace(/([^\n])\n(?=(?:\*\*(?:Ngày|Day)\s+\d+\*\*|#{1,4}\s+(?:Ngày|Day)\s+\d+))/gi, '$1\n\n')
    .split(/\n\s*\n/).filter(Boolean)
  return (
    <div className="space-y-4 break-words">
      {blocks.map((block, index) => {
        const heading = /^(?:\*\*((?:Ngày|Day)\s+\d+)\*\*|#{1,4}\s+((?:Ngày|Day)\s+\d+))\s*\n?([\s\S]*)$/i.exec(block.trim())
        return heading ? (
          <section key={index} className="space-y-2">
            <h3 className="text-base font-semibold leading-6 text-brand-navy">{heading[1] ?? heading[2]}</h3>
            {heading[3] && <p className="whitespace-pre-wrap leading-7">{inlineText(heading[3])}</p>}
          </section>
        ) : <p key={index} className="whitespace-pre-wrap leading-7">{inlineText(block)}</p>
      })}
    </div>
  )
}
