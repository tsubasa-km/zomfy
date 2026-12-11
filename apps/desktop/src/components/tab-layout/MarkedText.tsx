/** `text` with the characters at `marks` (a search's matches) drawn strong. */
export function Marked({ text, marks }: { text: string; marks?: number[] }) {
  if (!marks || marks.length === 0) return <>{text}</>
  const set = new Set(marks)
  return (
    <>
      {Array.from(text).map((char, i) =>
        set.has(i) ? (
          <span key={i} className="font-semibold text-foreground">
            {char}
          </span>
        ) : (
          char
        )
      )}
    </>
  )
}
