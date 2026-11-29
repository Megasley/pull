import { Fragment } from "react";

import { type InlineNode, parseRichText } from "@/lib/events/rich-text";

function Inline({ nodes }: { nodes: InlineNode[] }) {
  return nodes.map((node, index) => {
    if (node.type === "text") return <Fragment key={index}>{node.text}</Fragment>;
    if (node.type === "bold") {
      return (
        <strong key={index} className="font-semibold">
          <Inline nodes={node.children} />
        </strong>
      );
    }
    return (
      <a
        key={index}
        href={node.href}
        target="_blank"
        rel="noopener noreferrer"
        className="font-medium underline decoration-signal decoration-2 underline-offset-4 hover:decoration-ink"
      >
        {node.text}
      </a>
    );
  });
}

/** Renders an event description written with the light formatting in rich-text.ts. */
export function EventDescription({ source }: { source: string }) {
  return (
    <div className="space-y-4 leading-relaxed">
      {parseRichText(source).map((block, index) => {
        if (block.type === "heading") {
          return (
            <h3
              key={index}
              className="mt-2 border-l-4 border-signal pl-3 text-lg font-bold tracking-[-0.02em]"
            >
              <Inline nodes={block.children} />
            </h3>
          );
        }
        if (block.type === "list") {
          return (
            <ul key={index} className="list-disc space-y-2 pl-5 marker:text-ink">
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>
                  <Inline nodes={item} />
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={index} className="whitespace-pre-line">
            <Inline nodes={block.children} />
          </p>
        );
      })}
    </div>
  );
}
