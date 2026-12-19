import { Eye, EyeOff, Pause, Play, Square } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BUBBLE_MS, bubbleText, closesPoint, lookAt, memberHue, readSceneShown, SCENE_HEIGHT, SCENE_KEY, SCENE_WIDTH, type Seat, sceneSeats } from '../../../shared/meeting-scene'
import type { CompanyActor, Meeting, MeetingTurn } from '../../../shared/types'
import { useT } from '../i18n/useT'
import { Icon } from '../umbra/Icon'

interface Bubble {
  id: string
  text: string
  closing: boolean
}

const readShown = (): boolean => {
  try {
    return readSceneShown(localStorage.getItem(SCENE_KEY))
  } catch {
    return true
  }
}

const saveShown = (shown: boolean): void => {
  try {
    if (shown) localStorage.removeItem(SCENE_KEY)
    else localStorage.setItem(SCENE_KEY, 'hidden')
  } catch {
    // Storage can be missing; the choice then lasts for the session.
  }
}

/** Spec 068: the meeting drawn as a room of little robots, from what the meeting already has (BR-1). */
export function MeetingScene({ meeting, working, name }: { meeting: Meeting; working: string[]; name(a: CompanyActor): string }): React.JSX.Element {
  const tr = useT()
  const [shown, setShown] = useState(readShown)
  const [bubble, setBubble] = useState<Bubble | null>(null)
  const [replay, setReplay] = useState<{ index: number; paused: boolean } | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const seen = useRef(meeting.transcript.length)
  const seats = useMemo(() => sceneSeats(meeting), [meeting])

  const show = useCallback(
    (turn: MeetingTurn | undefined, hold = BUBBLE_MS): void => {
      window.clearTimeout(timer.current)
      if (!turn || !seats.some((s) => s.id === turn.speaker)) {
        setBubble(null)
        return
      }
      setBubble({ id: turn.speaker, text: bubbleText(turn.text), closing: turn.speaker === meeting.chair && closesPoint(turn.text) })
      if (hold > 0) timer.current = window.setTimeout(() => setBubble(null), hold)
    },
    [seats, meeting.chair]
  )

  // Live: a new turn opens its speaker's bubble (AC-1.3).
  useEffect(() => {
    const count = meeting.transcript.length
    if (!replay && count > seen.current) show(meeting.transcript[count - 1])
    seen.current = count
  }, [meeting.transcript, replay, show])

  // Replay of a finished meeting, one turn every BUBBLE_MS (AC-3.1).
  useEffect(() => {
    if (!replay || replay.paused) return
    show(meeting.transcript[replay.index], 0)
    const next = window.setTimeout(() => {
      if (replay.index + 1 < meeting.transcript.length) setReplay({ index: replay.index + 1, paused: false })
      else {
        setReplay(null)
        setBubble(null)
      }
    }, BUBBLE_MS)
    return () => window.clearTimeout(next)
  }, [replay, meeting.transcript, show])

  useEffect(() => () => window.clearTimeout(timer.current), [])

  const toggle = (): void => {
    saveShown(!shown)
    setShown(!shown)
  }
  const stop = (): void => {
    setReplay(null)
    setBubble(null)
  }

  const live = meeting.status === 'live' ? meeting.participants.find((id) => working.includes(id)) : undefined
  const focusId = live ?? bubble?.id
  const focus = seats.find((s) => s.id === focusId)
  const canReplay = meeting.status === 'done' && meeting.transcript.length > 0
  const ordered = [...seats.filter((s) => s.side === 'top'), null, ...seats.filter((s) => s.side !== 'top')]

  return (
    <div className="meeting-scene-wrap">
      <div className="row meeting-scene-bar">
        <button type="button" className="ghost small" onClick={toggle} aria-pressed={!shown}>
          <Icon icon={shown ? EyeOff : Eye} size={14} /> {tr(shown ? 'companies.meeting.scene.hide' : 'companies.meeting.scene.show')}
        </button>
        {shown && canReplay && !replay && (
          <button type="button" className="ghost small" onClick={() => setReplay({ index: 0, paused: false })}>
            <Icon icon={Play} size={14} /> {tr('companies.meeting.scene.replay')}
          </button>
        )}
        {shown && replay && (
          <>
            <button type="button" className="ghost small" onClick={() => setReplay({ ...replay, paused: !replay.paused })}>
              <Icon icon={replay.paused ? Play : Pause} size={14} /> {tr(replay.paused ? 'companies.meeting.scene.resume' : 'companies.meeting.scene.pause')}
            </button>
            <button type="button" className="ghost small" onClick={stop}>
              <Icon icon={Square} size={14} /> {tr('companies.meeting.scene.stop')}
            </button>
            <span className="small muted">
              {replay.index + 1} / {meeting.transcript.length}
            </span>
          </>
        )}
      </div>
      {shown && (
        <div className="meeting-scene" role="img" aria-label={tr('companies.meeting.scene.aria', { topic: meeting.topic })}>
          <svg viewBox={`0 0 ${SCENE_WIDTH} ${SCENE_HEIGHT}`} aria-hidden="true">
            {ordered.map((seat) =>
              seat ? (
                <Robot
                  key={seat.id}
                  seat={seat}
                  label={name(seat.id)}
                  chair={seat.id === meeting.chair}
                  speaking={seat.id === focusId}
                  closing={bubble?.closing === true && seat.id === bubble.id}
                  look={lookAt(seat, focus)}
                />
              ) : (
                <ellipse key="table" className="scene-table" cx={SCENE_WIDTH / 2} cy={122} rx={200} ry={40} />
              )
            )}
          </svg>
          {bubble &&
            (() => {
              const seat = seats.find((s) => s.id === bubble.id)
              if (!seat || !bubble.text) return null
              const left = Math.min(80, Math.max(20, (seat.x / SCENE_WIDTH) * 100))
              return (
                <div
                  key={`${bubble.id}-${bubble.text}`}
                  className={`scene-bubble${seat.side === 'top' ? ' below' : ''}`}
                  style={{ left: `${left}%`, top: `${((seat.side === 'top' ? seat.y + 30 : seat.y - 48) / SCENE_HEIGHT) * 100}%` }}
                >
                  <strong>{name(bubble.id)}</strong> {bubble.text}
                </div>
              )
            })()}
        </div>
      )}
    </div>
  )
}

function Robot({ seat, label, chair, speaking, closing, look }: { seat: Seat; label: string; chair: boolean; speaking: boolean; closing: boolean; look: 'left' | 'right' | 'front' }): React.JSX.Element {
  const turn = look === 'left' ? -4 : look === 'right' ? 4 : 0
  return (
    <g className={`scene-robot${speaking ? ' speaking' : ''}${closing ? ' closing' : ''}`} transform={`translate(${seat.x} ${seat.y}) scale(1.3)`} style={{ '--hue': memberHue(seat.id) } as React.CSSProperties}>
      <rect className="scene-chair" x={-17} y={-12} width={34} height={36} rx={7} />
      <rect className="scene-body" x={-12} y={-2} width={24} height={22} rx={7} />
      <g className="scene-arm">
        <rect className="scene-body" x={12} y={0} width={6} height={15} rx={3} />
      </g>
      {chair && <path className="scene-bow" d="M-8 -4 L0 0 L-8 4 Z M8 -4 L0 0 L8 4 Z" />}
      <g className="scene-head" style={{ transform: `translateX(${turn}px) rotate(${turn * 3}deg)` }}>
        <line className="scene-antenna" x1={0} y1={-27} x2={0} y2={-33} />
        <circle className="scene-light" cx={0} cy={-34} r={2.6} />
        <rect className="scene-skull" x={-14} y={-27} width={28} height={23} rx={8} />
        <rect className="scene-screen" x={-10} y={-23} width={20} height={14} rx={5} />
        <circle className="scene-eye" cx={-4 + turn / 2} cy={-17} r={1.8} />
        <circle className="scene-eye" cx={4 + turn / 2} cy={-17} r={1.8} />
        <rect className="scene-mouth" x={-3 + turn / 2} y={-13} width={6} height={1.6} rx={0.8} />
      </g>
      <text className="scene-name" x={0} y={seat.side === 'top' ? -40 : 32} textAnchor="middle">
        {label.length > 16 ? `${label.slice(0, 15)}…` : label}
      </text>
    </g>
  )
}
