/** A colour's dot (a reel, a file colour, a shop colour); striped when its look is unknown. */
export function Swatch({
  hex,
  large = false,
}: {
  hex: string | null;
  large?: boolean;
}) {
  const size = large ? 'h-8 w-8' : 'h-4 w-4';
  return (
    <span
      aria-hidden
      className={`${size} inline-block shrink-0 rounded-full border border-border`}
      style={
        hex
          ? { backgroundColor: hex }
          : {
              backgroundImage:
                'repeating-linear-gradient(45deg, var(--color-border) 0 3px, transparent 3px 6px)',
            }
      }
    />
  );
}
