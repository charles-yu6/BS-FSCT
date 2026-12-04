import React, { useEffect, useRef, useState } from 'react'

// B5 凸版印刷间：六个入口页各一幅版画，运行总表时印刷机走纸一次。
// 动效只用 WAAPI；系统减弱动态时静止展示单帧。

const entrance = {
  plan: ['scale(.84,.92) rotate(-2deg)', 'scale(1.015,1.008)'],
  monthly: ['scaleY(.63) skewX(-7deg)', 'scaleY(1.025)'],
  delivery: ['translate(-15px,-6px) rotate(-3deg)', 'translate(1px,0)'],
  board: ['scaleX(.66)', 'scaleX(1.01)'],
  recipes: ['translate(7px,-10px) rotate(4deg)', 'translate(0,1px)'],
  products: ['translate(-4px,-12px) rotate(-2deg)', 'translate(0,1px)'],
}

const easing = 'cubic-bezier(.22,.6,.32,1)'
const move = (element, transforms, duration) =>
  element.animate(
    transforms.map((transform) => ({ transform, easing })),
    { duration, iterations: 1 },
  )

export function PressScene({ scene, runStamp = 0 }) {
  const host = useRef(null)
  const [reduced, setReduced] = useState(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  const previous = useRef({ scene: null, stamp: runStamp })

  function stop() {
    const node = host.current
    if (!node) return
    for (const animation of node.getAnimations({ subtree: true }))
      animation.cancel()
  }

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = () => {
      setReduced(media.matches)
      if (media.matches) stop()
    }
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => stop, [])

  useEffect(() => {
    const prev = previous.current
    previous.current = { scene, stamp: runStamp }
    if (reduced || !host.current) return
    if (runStamp !== prev.stamp && scene === 'plan') void playRun()
    else if (scene !== prev.scene) playEntrance(scene)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, runStamp, reduced])

  function artOf(key) {
    return host.current?.querySelector('[data-scene="' + key + '"]')
  }
  function partOf(key) {
    return artOf(key)?.querySelector(
      key === 'plan' ? '.print-sheet' : '.scene-motion',
    )
  }
  function playEntrance(key) {
    stop()
    const part = partOf(key)
    if (part) move(part, [...entrance[key], 'none'], 620)
  }
  async function playRun() {
    // 一次一个部件；切换页面或开启减弱动态会取消序列。
    stop()
    const art = artOf('plan'),
      part = partOf('plan')
    if (!art || !part) return
    try {
      await move(art.querySelector('.flywheel'), ['none', 'rotate(90deg)'], 210)
        .finished
      await move(part, ['scale(.92,.95)', 'scale(1.025,1.01)', 'none'], 255)
        .finished
      await move(
        art.querySelector('.register-mark'),
        ['translate(-2px,-4px)', 'none'],
        155,
      ).finished
    } catch (error) {
      if (error.name !== 'AbortError') throw error
    }
  }

  return (
    <div className="press-scene" aria-hidden="true" ref={host}>
      <svg
        viewBox="0 0 370 98"
        focusable="false"
        className="press-art"
        data-scene="plan"
        hidden={scene !== 'plan'}
      >
        <defs>
          <pattern
            id="engraving"
            patternUnits="userSpaceOnUse"
            width="5"
            height="5"
          >
            <path
              d="M-1 5 4 0 M3 6 7 2"
              stroke="var(--press-ink)"
              strokeWidth="1"
            />
          </pattern>
          <g
            id="wheel-spokes"
            fill="none"
            stroke="var(--press-paper)"
            strokeWidth="3"
            strokeLinecap="round"
          >
            <path d="M0-4 Q-1-10 2-16 M4 0 Q11-1 16 2 M0 4 Q1 11-2 16 M-4 0 Q-11 1-16-2" />
          </g>
        </defs>
        {/* Offset shadow, incoming stock and inclined feed board. */}
        <path
          d="M10 88 Q56 83 143 84 L207 81 307 86 Q263 93 109 94 Q37 94 10 91 Z"
          fill="var(--press-shadow)"
        />
        <g
          strokeLinejoin="round"
          strokeLinecap="round"
          stroke="var(--press-ink)"
        >
          <path
            d="M4 29 57 21 99 40 48 47 Z"
            fill="var(--press-paper)"
            strokeWidth="2"
          />
          <path
            d="m6 33 44 17 46-8 M9 36 49 53 85 47"
            fill="none"
            strokeWidth="1.4"
          />
          <path d="M3 38 48 55 99 47 102 51 48 62 1 41 Z" fill="var(--press-ink)" />
          <path
            d="m25 30 25 9 19-3 M32 27l27 9"
            fill="none"
            stroke="var(--press-red)"
            strokeWidth="1.8"
          />
          {/* Cast-iron chassis in three-quarter view, with a long bed and bolted shelf. */}
          <path
            d="M59 64 151 46 207 57 119 82 57 75 Z"
            fill="var(--press-sage)"
            strokeWidth="2.5"
          />
          <path
            d="M58 74 118 80 208 56 206 65 119 90 59 83 Z"
            fill="var(--press-ink)"
            strokeWidth="2"
          />
          <path
            d="m72 77 5 10 15 1 1-8 M139 77l2 6 11-3 2-7"
            fill="var(--press-ink)"
            strokeWidth="2"
          />
          <path
            d="m83 75 34 4 63-16"
            fill="none"
            stroke="var(--press-paper)"
            strokeWidth="1.7"
          />
          {/* Rear and front side frames, bearing housings and adjustment screws. */}
          <path
            d="m122 51 5-25 6-8 9-2 8 6 9 30-15 6-6-22-3 22Z"
            fill="var(--press-ink)"
            strokeWidth="3"
          />
          <path d="M135 18 133 10m-7 1 17-3" fill="none" strokeWidth="3.5" />
          <path
            d="m59 67 7-33 7-6 13 1 6 8 7 27-9 7-9-26-5 26 Z"
            fill="var(--press-sage)"
            strokeWidth="3"
          />
          <path d="m74 28-2-13m-8 1 17-3" fill="none" strokeWidth="4" />
          <path
            d="m65 14 12-2"
            fill="none"
            stroke="var(--press-paper)"
            strokeWidth="1"
          />
          {/* Two long oblique cylinders with contrasting engraved ends. */}
          <path
            d="M81 49 140 35 Q147 34 150 41 Q154 50 146 54 L87 67 Q78 68 76 60 Q74 54 81 49Z"
            fill="var(--press-sage)"
            strokeWidth="2.8"
          />
          <path
            d="m84 52 55-13m-47 24 53-12"
            fill="none"
            stroke="var(--press-paper)"
            strokeWidth="1.8"
          />
          <ellipse
            cx="83"
            cy="58"
            rx="8"
            ry="10"
            fill="var(--press-ink)"
            strokeWidth="2"
          />
          <g className="lower-roller">
            <path
              d="m79 54 5 8m-3-9 4 5"
              stroke="var(--press-paper)"
              strokeWidth="1.6"
            />
          </g>
          <path
            d="m83 26 58-14q8-2 12 7 3 10-5 14L89 47Q80 49 77 40q-3-9 6-14Z"
            fill="var(--press-red)"
            strokeWidth="2.8"
          />
          <path
            d="m88 29 53-13m-47 17 49-12"
            fill="none"
            stroke="var(--press-paper)"
            strokeWidth="1.8"
          />
          <path
            d="m95 41 53-13"
            fill="none"
            stroke="var(--press-ink)"
            strokeWidth="2"
          />
          <ellipse
            cx="85"
            cy="37"
            rx="8"
            ry="10"
            fill="var(--press-ink)"
            strokeWidth="2"
          />
          <g className="upper-roller">
            <path
              d="m80 36 8-3m-5 6 5-2"
              stroke="var(--press-paper)"
              strokeWidth="2"
            />
          </g>
          {/* The annual sheet leaves the nip, curls over the lip, and turns back at its far end. */}
          <g className="print-sheet">
            <path
              d="M88 47 146 33 C181 32 184 66 224 65 C252 66 272 40 310 37 C322 35 331 37 338 40 L306 56 C270 61 256 85 218 87 C163 90 150 57 116 56Z"
              fill="var(--press-red)"
              strokeWidth="1.6"
              transform="translate(1 2)"
            />
            <path
              d="M88 47 146 33 C181 32 184 66 224 65 C252 66 272 40 310 37 C322 35 331 37 338 40 L306 56 C270 61 256 85 218 87 C163 90 150 57 116 56Z"
              fill="var(--press-paper)"
              strokeWidth="2.5"
            />
            <path
              d="M307 56 Q304 50 310 46 Q322 38 338 40 L354 45 Q336 44 320 53 L313 58Z"
              fill="var(--press-sage)"
              strokeWidth="2.2"
            />
            <path d="M310 54q7-10 25-13" fill="none" strokeWidth="1.2" />
            <g fill="none" strokeWidth="1.1" opacity=".83">
              <path d="M145 39 C174 39 186 74 224 71 C260 70 276 44 307 43 M134 43 C164 43 178 79 219 77 C251 77 271 53 295 50 M124 48 C161 49 177 82 215 82 C249 83 262 60 288 55" />
              <path d="m157 42-18 8m28-2-16 10m26-4-15 11m25-4-14 13m26-8-14 13m26-10-12 13m25-12-11 13m27-15-12 14m28-20-12 15m26-23-11 15m26-22-12 16m26-21-11 14" />
            </g>
            <g
              className="register-mark"
              stroke="var(--press-red)"
              strokeWidth="2.4"
              fill="none"
            >
              <path d="m165 46-16 10m44 6-13 13m49-6-12 14m62-29-12 15" />
            </g>
          </g>
          {/* Handwheel, crank pin and side bracket in front of the delivery bed. */}
          <path
            d="m68 49 13 2 6 9-6 13-15 5-13-7Z"
            fill="var(--press-sage)"
            strokeWidth="2.3"
          />
          <path
            d="M53 37Q71 31 78 49q6 18-12 29-20 8-29-9-8-20 16-32Z"
            fill="var(--press-red)"
            strokeWidth="2"
          />
          <circle
            cx="55"
            cy="57"
            r="21"
            fill="var(--press-ink)"
            strokeWidth="2"
          />
          <circle
            cx="55"
            cy="57"
            r="17.5"
            fill="none"
            stroke="var(--press-paper)"
            strokeWidth="1.5"
          />
          <g className="flywheel">
            <use href="#wheel-spokes" x="55" y="57" />
            <circle
              cx="55"
              cy="40.8"
              r="2.6"
              fill="var(--press-red)"
              strokeWidth="1"
            />
          </g>
          <circle
            cx="55"
            cy="57"
            r="4"
            fill="var(--press-paper)"
            strokeWidth="1.4"
          />
          <path
            d="m109 78 28-7-2 5-23 6Z"
            fill="url(#engraving)"
            strokeWidth=".7"
          />
          <path
            d="m27 90 16 1m185-1 34-3m-2 5 12-2"
            fill="none"
            strokeWidth="1.1"
          />
        </g>
      </svg>

      <svg
        className="press-art vignette"
        data-scene="monthly"
        viewBox="0 0 280 98"
        hidden={scene !== 'monthly'}
        focusable="false"
      >
        <ellipse className="shadow" cx="147" cy="86" rx="102" ry="5" />
        <path className="solid" d="m56 78 27-61 140-4 22 65-34-4-144 11Z" />
        <path className="sage" d="m221 17 18 56-26-2Z" />
        <path className="paper" d="m82 21 139-5-17 60-141 8Zm-17 65 142-8m-136 11 135-8" />
        <g className="scene-motion">
          <path className="paper" d="m81 21 140-5-14 51q-14 0-20 6l-125 8Z" />
          <path className="red" d="m80 22 140-5-3 12-140 6Z" />
          <path
            className="rule"
            d="m118 47 82-5m-86 16 83-5m-88 15 82-5m-53-20-7 24m27-25-7 24m27-26-7 25"
          />
          <path className="accent" d="m134 57 13-1-2 7-13 1Z" />
          <path className="detail" d="m85 47 14-1-6 18-14 1Zm8 0-6 18" />
          <path className="sage" d="m186 73 7-9 14 3Z" />
        </g>
        <path
          className="detail"
          d="m94 24q-6-19 5-18 6 0 6 9m29 7q-6-19 5-18 6 0 6 9m30 7q-6-18 5-17 6 0 6 8"
        />
      </svg>

      <svg
        className="press-art vignette"
        data-scene="delivery"
        viewBox="0 0 280 98"
        hidden={scene !== 'delivery'}
        focusable="false"
      >
        <path className="shadow" d="m19 80 92-28 151 18-89 22Z" />
        <path className="solid" d="m28 69 84-24 140 15-1 11-79 22L29 78Z" />
        <path className="sage" d="m32 64 77-22 138 15-78 27L31 71Z" />
        <path className="paper" d="m37 60 85-26 126 19-78 27Z" />
        <path className="rule" d="m46 68 124 16 69-22m-190 11 124 15 64-20" />
        <g className="scene-motion">
          <path className="red" d="m33 57 82-29 135 14-78 31Z" />
          <path
            className="paper"
            d="m33 53 85-31q53 7 107 8 12 1 23 9l-79 31q-64-10-136-17Z"
          />
          <path className="sage" d="m218 30 6 9 24 0q-10-8-15-8Z" />
          <path className="accent" d="m69 48 44-16 11 1-43 16Z" />
          <path
            className="rule"
            d="m94 51 44-16m-29 18 44-16m-23 14 42-16m-66 22 62 8 46-17-64-8Zm46-8-45 17"
          />
          <path className="red" d="m181 51 18-6 12 2-18 6Z" />
        </g>
      </svg>

      <svg
        className="press-art vignette"
        data-scene="board"
        viewBox="0 0 280 98"
        hidden={scene !== 'board'}
        focusable="false"
      >
        <ellipse className="shadow" cx="145" cy="88" rx="98" ry="4" />
        <path className="solid" d="m98 71-7 16-10 1 10-18Zm98-3 14 16-9 1-14-15Z" />
        <path className="red" d="m49 18 178-8 8 62-180 11Z" />
        <path className="paper" d="m44 14 179-8 8 62-180 10Z" />
        <path className="solid" d="m43 13 180-9 3 6-182 10Z" />
        <path className="rule" d="m65 30 2 34 143-8m-144-4 142-8m-139-2 139-8" />
        <path
          className="sage"
          d="m80 62-1-12 13-2 1 13Zm24-1-2-22 14-1 2 22Zm25-2-2-18 14-1 1 18Zm25-1-3-28 15-1 2 27Zm25-3-3-32 16-1 2 32Z"
        />
        <g className="scene-motion">
          <path
            className="red"
            d="m69 58 40-26 26 2 44-20 2 3-44 21-27-2-40 25Z"
          />
          <path className="accent" d="m172 14 14-3-6 10Z" />
        </g>
        <path className="detail" d="m53 73 24-2m121-7 18-1" />
      </svg>

      <svg
        className="press-art vignette"
        data-scene="recipes"
        viewBox="0 0 280 98"
        hidden={scene !== 'recipes'}
        focusable="false"
      >
        <path className="shadow" d="m22 80 110-26 129 14-98 24Z" />
        <path className="solid" d="m25 61 90-38 141 23-1 17-94 28L27 72Z" />
        <path className="sage" d="m25 58 94-36 136 21-95 39Z" />
        <path className="paper" d="m37 58 84-29 120 16-84 31Z" />
        <path
          className="rule"
          d="m74 45 120 17m-90-28 118 17m-110-20-78 29m119-25-79 31m119-26-79 31"
        />
        <path
          className="sage"
          d="m46 54 30-12 25 3-30 13v7l-25-4Zm34-14 30-10 25 3-30 12v8l-25-5Z"
        />
        <path className="detail" d="m57 55 15-7 11 2-14 7m21-17 16-6 8 1-15 7" />
        <path className="red" d="m112 60 34-12 29 5-34 13v6l-29-5Z" />
        <g className="scene-motion">
          <path className="solid" d="m152 45 31-14 35 5v13l-32 14-35-7Z" />
          <path className="red" d="m151 44 33-15 35 6-33 16Z" />
          <path
            className="paper"
            d="m164 44 18-8 18 2-17 9Zm13-3 8 1 6-4Z"
          />
          <path className="rule" d="m186 53 1 7" />
        </g>
        <path className="detail" d="m48 70 24 3m112 4 27-10" />
      </svg>

      <svg
        className="press-art vignette"
        data-scene="products"
        viewBox="0 0 280 98"
        hidden={scene !== 'products'}
        focusable="false"
      >
        <ellipse className="shadow" cx="146" cy="87" rx="106" ry="5" />
        <path className="solid" d="m37 43 142-21 64 17-139 33Z" />
        <path
          className="sage"
          d="m53 47-3-22 98-15 8-6 31-3 4 5 14-1 5 32Z"
        />
        <path className="paper" d="m63 54-3-26 56-8 7-7 29-5 6 6 43-6 5 28Z" />
        <g className="scene-motion">
          <path className="paper" d="m70 57-4-25 27-4 5-8 36-6 7 7 71-10 6 28Z" />
          <path className="accent" d="m99 23 30-5 3 3-32 5Z" />
          <path className="rule" d="m83 39 111-17m-107 24 80-12" />
        </g>
        <path className="red" d="m37 43 62 12 143-24-2 31-138 28-64-16Z" />
        <path className="sage" d="m37 43 62 12 3 35-64-16Z" />
        <path className="detail" d="m101 60 133-24m-128 48 124-25m-187 1 1 8m12-6 1 8" />
        <path className="paper" d="m141 59 50-10 1 13-50 11Z" />
        <path className="rule" d="m149 64 32-6" />
      </svg>
    </div>
  )
}

export function ProofPrint() {
  return (
    <svg
      className="proof-print"
      viewBox="0 0 180 102"
      aria-hidden="true"
      focusable="false"
    >
      <g strokeLinejoin="round" strokeLinecap="round">
        {/* Three untrimmed proofs curl behind the resting ink roller. */}
        <path
          fill="var(--proof-tone)"
          d="M10 87q36-8 75-7 42-7 79 1-15 9-65 13-48 4-89-3z"
        />
        <g fill="var(--side)" stroke="var(--proof-ink)" strokeWidth="1.8">
          <path d="m28 72 9-53 60 2 13 48-2 7-63 7z" />
          <path d="m30 74 1-52 61-11 20 49-2 8-62 18z" />
          <path d="M20 30q25-6 57-19 7 18 19 33 7 9 20 17l-57 27q-18-8-27-23-9-14-12-35z" />
        </g>
        <path
          fill="var(--proof-tone)"
          d="m31 35 41-15 5 12-40 16z M40 53l40-16 7 9-41 18z"
        />
        <g fill="none" stroke="var(--proof-ink)" strokeWidth="1.25">
          <path d="m39 40 28-11m-21 29 31-13 M48 70l27-12m-23 17 15-7" />
          <path d="m24 32 1 4m0-4 4-1 M76 16l3 5m-3-5-4 1" />
        </g>
        {/* The cylinder, axle and tapering wood grip share one oblique axis. */}
        <path
          fill="var(--proof-ink)"
          d="M72 65 113 47q6-3 11 3 8 9 5 16L88 87q-7 4-14-5-7-11-2-17z"
        />
        <path fill="var(--proof-tone)" d="m77 65 36-15q2-1 4 0l-36 18z" />
        <ellipse
          cx="81"
          cy="76"
          rx="7.7"
          ry="12"
          transform="rotate(-29 81 76)"
          fill="var(--side)"
          stroke="var(--proof-ink)"
          strokeWidth="2.2"
        />
        <path
          d="m80 77-5 3m49-24 9-4"
          fill="none"
          stroke="var(--proof-ink)"
          strokeWidth="3.8"
        />
        <path
          d="m131 50 21-13q5-3 8 2 2 4-3 7l-24 9z"
          fill="var(--proof-tone)"
          stroke="var(--proof-ink)"
          strokeWidth="2"
        />
        <path
          d="m140 47 13-7"
          fill="none"
          stroke="var(--side)"
          strokeWidth="1.2"
        />
      </g>
    </svg>
  )
}
