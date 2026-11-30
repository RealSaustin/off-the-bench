import { describe, expect, it } from 'vitest'
import { FIELD_H, FIELD_VB, MID_Y } from '../nfl/components/Field'
import { COURT_VB } from '../components/Court'
import { LIFT, projectPoint, stageGeo } from '../nfl/components/FieldStage'
import { APEX, arrowHead, flightSamples, passThenRunSamples, makeProjector, parabolaHeight, pathD, projectFlight, surfaceLine } from './play3d'

const fieldGeo = () => stageGeo(390, FIELD_VB.w / FIELD_VB.h, 40)
const P = () => makeProjector(fieldGeo(), FIELD_VB, { w: 390, h: 200 })

describe('field camera projection', () => {
  it('puts the near sideline lower and larger than the far sideline at the same yard line', () => {
    const p = P()
    const far = p(50, 0, 0)
    const near = p(50, FIELD_H, 0)
    expect(near.y).toBeGreaterThan(far.y)
    expect(near.s).toBeGreaterThan(far.s)
  })

  it('lifts a point with height above the turf (smaller screen y)', () => {
    const p = P()
    const turf = p(50, MID_Y, 0)
    const air = p(50, MID_Y, 16)
    expect(air.y).toBeLessThan(turf.y)
    expect(air.s).toBe(turf.s)
  })

  it('foreshortens a yard line: the near end is lower and larger', () => {
    const p = P()
    const a = p(25, 0.3, 0)
    const b = p(25, FIELD_H, 0)
    expect(b.y).toBeGreaterThan(a.y)
    expect(b.s).toBeGreaterThan(a.s)
    // the two ends stay close in x (a line across the field)
    expect(Math.abs(a.x - b.x)).toBeLessThan(40)
  })

  it('maps midfield near the horizontal center of a 390-wide stage', () => {
    const mid = P()(50, MID_Y, 0)
    expect(mid.x).toBeGreaterThan(160)
    expect(mid.x).toBeLessThan(230)
  })

  it('projectPoint and the projector agree', () => {
    const g = fieldGeo()
    const a = projectPoint(g, FIELD_VB, 70, MID_Y, 8)
    const b = makeProjector(g, FIELD_VB, { w: 390, h: 200 })(70, MID_Y, 8)
    expect(a).toEqual(b)
    expect(LIFT).toBeGreaterThan(1)
  })
})

describe('flight paths', () => {
  it('a parabola is zero at the ends and apex in the middle', () => {
    expect(parabolaHeight(0, 16)).toBe(0)
    expect(parabolaHeight(1, 16)).toBe(0)
    expect(parabolaHeight(0.5, 16)).toBe(16)
    expect(parabolaHeight(0.25, 16)).toBeCloseTo(12)
  })

  it('a pass rises above the turf and lands; a run stays on the ground; a kick is higher than a pass', () => {
    const pass = flightSamples(20, MID_Y, 55, MID_Y, APEX.pass)
    const run = flightSamples(20, MID_Y, 28, MID_Y, APEX.run)
    const kick = flightSamples(35, MID_Y, 75, MID_Y, APEX.kick)
    expect(pass[0].h).toBe(0)
    expect(pass.at(-1)!.h).toBe(0)
    expect(Math.max(...pass.map(s => s.h))).toBe(APEX.pass)
    expect(run.every(s => s.h === 0)).toBe(true)
    expect(Math.max(...kick.map(s => s.h))).toBeGreaterThan(Math.max(...pass.map(s => s.h)))
  })

  it('the airborne path sits above its ground shadow in screen space', () => {
    const p = P()
    const samples = flightSamples(20, MID_Y, 60, MID_Y, APEX.pass)
    const { air, ground } = projectFlight(p, samples)
    expect(air).toHaveLength(ground.length)
    const mid = Math.floor(air.length / 2)
    expect(air[mid].y).toBeLessThan(ground[mid].y)
    expect(air[0].y).toBeCloseTo(ground[0].y, 5)
    expect(air.at(-1)!.y).toBeCloseTo(ground.at(-1)!.y, 5)
    expect(pathD(air).startsWith('M')).toBe(true)
    expect(pathD(ground)).not.toBe(pathD(air))
  })

  it('an arrowhead on the turf points toward the end of the play', () => {
    const p = P()
    const d = arrowHead(p, 20, MID_Y, 50, MID_Y)
    const tip = p(50, MID_Y, 0)
    expect(d.startsWith(`M${tip.x.toFixed(2)},${tip.y.toFixed(2)}`)).toBe(true)
    expect(d.endsWith('Z')).toBe(true)
  })

  it('a line of scrimmage path has two projected ends', () => {
    const p = P()
    const d = surfaceLine(p, 35, 0, 35, FIELD_H)
    expect(d.split('L')).toHaveLength(2)
  })

  it('projects a court shot the same way, with the rim above the floor', () => {
    const g = stageGeo(390, COURT_VB.w / COURT_VB.h, 50)
    const p = makeProjector(g, COURT_VB, { w: 390, h: 200 })
    const floor = p(200, 250, 0)
    const rim = p(52, 250, 100)
    expect(rim.y).toBeLessThan(floor.y)
  })
})

describe('stage headroom', () => {
  it('keeps a midfield kick apex and its shadow inside the stage', () => {
    const g = fieldGeo()
    const ppy = g.pw / FIELD_VB.w
    const tall = stageGeo(390, FIELD_VB.w / FIELD_VB.h, 40, APEX.kick * LIFT * ppy * 1.2)
    const p = makeProjector(tall, FIELD_VB, { w: 390, h: tall.H })
    const samples = flightSamples(20, MID_Y, 70, MID_Y, APEX.kick)
    const { air, ground } = projectFlight(p, samples)
    const ys = [...air, ...ground].map(s => s.y)
    expect(Math.min(...ys)).toBeGreaterThan(2)
    expect(Math.max(...ys)).toBeLessThan(tall.H - 2)
  })
})

describe('run vs pass vs kick height', () => {
  it('a run stays at height 0 the whole way', () => {
    const run = flightSamples(20, MID_Y, 27, MID_Y, APEX.run)
    expect(run.every(s => s.h === 0)).toBe(true)
    expect(Math.max(...run.map(s => s.h))).toBe(0)
  })

  it('a pass rises in the air and lands; a kick is higher', () => {
    const pass = flightSamples(20, MID_Y, 55, MID_Y, APEX.pass)
    const kick = flightSamples(35, MID_Y, 75, MID_Y, APEX.kick)
    expect(pass[0].h).toBe(0)
    expect(pass.at(-1)!.h).toBe(0)
    expect(Math.max(...pass.map(s => s.h))).toBe(APEX.pass)
    expect(Math.max(...kick.map(s => s.h))).toBe(APEX.kick)
    expect(APEX.kick).toBeGreaterThan(APEX.pass)
    expect(APEX.run).toBe(0)
  })

  it('a catch with yards after catch arcs to the catch, then stays on the ground', () => {
    const samples = passThenRunSamples(20, MID_Y, 40, MID_Y, 52, MID_Y, APEX.pass, 24)
    expect(samples[0].h).toBe(0)
    expect(samples.at(-1)!.h).toBe(0)
    const midPass = samples.filter(s => s.x >= 20 && s.x <= 40)
    const afterCatch = samples.filter(s => s.x >= 40.2)
    expect(Math.max(...midPass.map(s => s.h))).toBe(APEX.pass)
    expect(afterCatch.every(s => s.h === 0)).toBe(true)
  })

  it('without a catch point, a pass arcs the whole way', () => {
    const samples = flightSamples(20, MID_Y, 52, MID_Y, APEX.pass)
    const mid = samples[Math.floor(samples.length / 2)]
    expect(mid.h).toBeGreaterThan(0)
    expect(samples.filter(s => s.h > 0).length).toBeGreaterThan(samples.length / 2)
  })
})

describe('ball flight + play tags (fieldviz)', () => {
  it('flight time grows with distance and stays in range', async () => {
    const { flyMs } = await import('./play3d')
    expect(flyMs('run', 2)).toBeLessThan(flyMs('run', 25))
    expect(flyMs('pass', 5)).toBeLessThan(flyMs('pass', 40))
    for (const k of ['run', 'yac', 'pass', 'kick', 'shot', 'ft'] as const) for (const d of [0, 10, 99]) {
      expect(flyMs(k, d)).toBeGreaterThanOrEqual(300); expect(flyMs(k, d)).toBeLessThanOrEqual(1500)
    }
  })
  it('ball is capped against the pin head', async () => {
    const { ballPx } = await import('./play3d')
    expect(ballPx('football', 2.77, 24)).toBeLessThanOrEqual(12)
    expect(ballPx('football', 10, 32)).toBeLessThanOrEqual(16)
    expect(ballPx('basketball', 0.36, 24)).toBeLessThanOrEqual(24 * 0.42)
  })
  it('placeTag never lands on the head, the avoid box, or outside the stage', async () => {
    const { placeTag } = await import('./play3d')
    const hit = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
    for (const cx of [14, 60, 195, 330, 376]) for (const prefer of [1, -1] as const) {
      const cy = 100, r = 12, w = 46, h = 20, W = 390, H = 200
      const ball = { x: cx + (prefer * 20) - 6, y: cy + 30, w: 12, h: 12 }
      const t = placeTag({ cx, cy, r, w, h, W, H, prefer, avoid: [ball] })
      const box = { x: t.x, y: t.y, w, h }
      expect(hit(box, { x: cx - r, y: cy - r, w: 2 * r, h: 2 * r })).toBe(false)
      expect(t.x).toBeGreaterThanOrEqual(0); expect(t.x + w).toBeLessThanOrEqual(W)
    }
  })
})

describe('glass skin helpers', () => {
  it('glowColor lifts dark team colors and keeps bright ones', async () => {
    const { glowColor } = await import('./vizSkin')
    expect(glowColor('#0090e8')).toBe('#0090e8')
    expect(glowColor('#0b162a')).not.toBe('#0b162a')
    expect(glowColor('nope')).toBe('nope')
  })
  it('glass pins keep the head size and use a teardrop tail as the stem', async () => {
    const { pinMetrics } = await import('../nfl/components/FieldStage')
    expect(pinMetrics(true, 390, true)).toEqual({ head: 27, stem: 16 })
    expect(pinMetrics(true, 1280, true)).toEqual({ head: 36, stem: 20 })
    expect(pinMetrics(true, 390, false)).toEqual({ head: 27, stem: 30 })
    expect(pinMetrics(false, 390, true)).toEqual({ head: 24, stem: 8 })
  })
})
