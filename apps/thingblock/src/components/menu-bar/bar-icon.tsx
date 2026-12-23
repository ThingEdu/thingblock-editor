const paths = {
  back: 'M15 5l-7 7 7 7',
  board: 'M5 11l1.6-4.2A2 2 0 018.5 5.5h7a2 2 0 011.9 1.3L19 11M3.5 11h17v6h-17zM7 17v2M17 17v2M7 14h.01M17 14h.01',
  down: 'M6 9l6 6 6-6',
  settings:
    'M12 15.2a3.2 3.2 0 100-6.4 3.2 3.2 0 000 6.4zM19 12a7 7 0 00-.1-1.3l2-1.5-2-3.4-2.3.9a7 7 0 00-2.2-1.3L14 3h-4l-.4 2.4a7 7 0 00-2.2 1.3l-2.3-.9-2 3.4 2 1.5a7 7 0 000 2.6l-2 1.5 2 3.4 2.3-.9a7 7 0 002.2 1.3L10 21h4l.4-2.4a7 7 0 002.2-1.3l2.3.9 2-3.4-2-1.5c.1-.4.1-.9.1-1.3z',
}

/**
 * A line icon of the ThingEdu shell's top bar, in the text's color.
 * @param props - React props.
 * @param props.name - Which icon.
 * @param props.size - Its width and height, in pixels.
 * @returns The icon, hidden from screen readers.
 */
const BarIcon = ({ name, size = 24 }: { name: keyof typeof paths; size?: number }) => (
  <svg
    aria-hidden="true"
    fill="none"
    height={size}
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
    strokeWidth="1.9"
    viewBox="0 0 24 24"
    width={size}
  >
    <path d={paths[name]} />
  </svg>
)

export default BarIcon
