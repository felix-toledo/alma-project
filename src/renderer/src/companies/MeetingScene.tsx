import { Eye, EyeOff, Pause, Play, Square } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BUBBLE_MS, bubbleText, closesPoint, lookAt, readSceneShown, SCENE_KEY, sceneSeats } from '../../../shared/meeting-scene'
import type { CompanyActor, Meeting, MeetingTurn } from '../../../shared/types'
import { useT } from '../i18n/useT'
import { Icon } from '../umbra/Icon'
import { createMeetingStage, type MeetingStage } from './meetingStage'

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

/** Spec 077: the meeting drawn as a room of Almitas, from what the meeting already has (BR-1). */
export function MeetingScene({ meeting, working, name }: { meeting: Meeting; working: string[]; name(a: CompanyActor): string }): React.JSX.Element {
  const tr = useT()
  const [shown, setShown] = useState(readShown)
  const [bubble, setBubble] = useState<Bubble | null>(null)
  const [replay, setReplay] = useState<{ index: number; paused: boolean } | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const seen = useRef(meeting.transcript.length)
  const spoke = meeting.transcript.some((turn) => turn.speaker === 'user')
  const seatKey = `${meeting.chair}|${meeting.participants.join(',')}|${spoke}`
  // biome-ignore lint/correctness/useExhaustiveDependencies: seats depend only on who is in the meeting (seatKey), not on every new snapshot
  const seats = useMemo(() => sceneSeats(meeting), [seatKey])
  const canvas = useRef<HTMLCanvasElement>(null)
  const stage = useRef<MeetingStage | null>(null)
  const [ready, setReady] = useState(0)
  const [failed, setFailed] = useState(false)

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
  const closing = bubble?.closing === true && bubble.id === focusId
  const canReplay = meeting.status === 'done' && meeting.transcript.length > 0

  useEffect(() => {
    if (!shown || !canvas.current) return
    const built = createMeetingStage(canvas.current, seats)
    if (!built) {
      setFailed(true)
      return
    }
    stage.current = built
    setReady((n) => n + 1)
    return () => {
      built.dispose()
      stage.current = null
    }
  }, [shown, seats])

  // biome-ignore lint/correctness/useExhaustiveDependencies: ready says a new stage exists and must get the current state
  useEffect(() => {
    const focus = seats.find((s) => s.id === focusId)
    stage.current?.update({ speaker: focusId, closing, looks: Object.fromEntries(seats.map((s) => [s.id, lookAt(s, focus)])) })
  }, [seats, focusId, closing, ready])

  const anchor = bubble?.text ? stage.current?.anchor(bubble.id) : null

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
      {shown && !failed && (
        <div className="meeting-scene" role="img" aria-label={tr('companies.meeting.scene.aria', { topic: meeting.topic })}>
          <canvas ref={canvas} aria-hidden="true" />
          {ready > 0 &&
            seats.map((seat) => {
              const at = stage.current?.anchor(seat.id)
              return at ? (
                <span key={seat.id} className={`scene-name${seat.id === focusId ? ' speaking' : ''}`} style={{ left: `${at.x * 100}%` }}>
                  {name(seat.id)}
                </span>
              ) : null
            })}
          {bubble && anchor && (
            <div key={`${bubble.id}-${bubble.text}`} className="scene-bubble" style={{ left: `${Math.min(80, Math.max(20, anchor.x * 100))}%` }}>
              <strong>{name(bubble.id)}</strong> {bubble.text}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
