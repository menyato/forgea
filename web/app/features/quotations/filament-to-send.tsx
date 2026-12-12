import {
  CLIENT_FILAMENT_WORDS,
  type ClientFilament,
  clientFilamentList,
} from '@forgea/types';

/**
 * The colours the client sends us themselves, and how much of each to send (none: nothing
 * shown): on a quotation, by its lines, and on their request.
 */
export function FilamentToSend({
  lines,
}: {
  lines: readonly {
    description: string;
    clientFilament: readonly ClientFilament[];
  }[];
}) {
  const toSend = clientFilamentList(lines);
  if (toSend.length === 0) return null;
  return (
    <section
      aria-label={CLIENT_FILAMENT_WORDS.title}
      className="grid max-w-[65ch] gap-1 rounded-lg border border-border p-4 text-sm"
    >
      <h2 className="font-semibold">{CLIENT_FILAMENT_WORDS.title}</h2>
      <p className="text-text-muted">{CLIENT_FILAMENT_WORDS.intro}</p>
      <ul className="list-disc pl-5">
        {toSend.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
    </section>
  );
}
