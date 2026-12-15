// Alma's robot as a small face (head, visor, eyes and smile) for buttons and titles, in the colors the user chose.
import { useRobotLook } from './useRobotLook'

export function RobotFace({ size = 24 }: { size?: number }): React.JSX.Element {
  const look = useRobotLook()
  return (
    <svg className="robot-face" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      {look.antenna && (
        <>
          <line x1="16" y1="5.5" x2="16" y2="2.8" stroke={look.accent} strokeWidth="1.4" strokeLinecap="round" />
          <circle cx="16" cy="2.4" r="1.6" fill="#ffd36b" />
        </>
      )}
      <rect x="2" y="13" width="3.2" height="7" rx="1.6" fill={look.accent} />
      <rect x="26.8" y="13" width="3.2" height="7" rx="1.6" fill={look.accent} />
      <ellipse cx="16" cy="17" rx="12.4" ry="11" fill={look.body} />
      <rect x="6.6" y="10.4" width="18.8" height="13.4" rx="6.4" fill="#0b121b" />
      <g className="robot-face-eyes" fill={look.light}>
        <ellipse cx="12.2" cy="15.6" rx="1.9" ry="2.5" />
        <ellipse cx="19.8" cy="15.6" rx="1.9" ry="2.5" />
      </g>
      <path d="M13.6 19.6q2.4 2.2 4.8 0" fill="none" stroke={look.light} strokeWidth="1.3" strokeLinecap="round" />
      {look.cheeks && (
        <>
          <ellipse cx="9.4" cy="19.4" rx="1.3" ry="0.8" fill="#ff9bb8" />
          <ellipse cx="22.6" cy="19.4" rx="1.3" ry="0.8" fill="#ff9bb8" />
        </>
      )}
    </svg>
  )
}
