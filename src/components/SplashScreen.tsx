import { useEffect } from 'react'

export function SplashScreen({ onComplete }: { onComplete: () => void }) {
  useEffect(() => {
    const timer = window.setTimeout(onComplete, 4000)
    return () => window.clearTimeout(timer)
  }, [onComplete])

  return (
    <div className="bo-splash" role="status" aria-label="B.O Electrical Solutions loading">
      <style>{`
        .bo-splash{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;overflow:hidden;background:radial-gradient(ellipse at center,#102b4c 0%,#081426 58%,#050d19 100%);color:#fff;animation:bo-splash-out .55s ease 3.45s forwards}
        .bo-splash-inner{display:flex;flex-direction:column;align-items:center;text-align:center;padding:24px}
        .bo-mark{display:flex;align-items:center;justify-content:center;gap:18px;font-family:'Space Grotesk',sans-serif;font-size:clamp(92px,24vw,142px);font-weight:700;line-height:1;letter-spacing:-.09em}
        .bo-letter{display:block;text-shadow:0 0 24px rgba(49,159,255,.35)}
        .bo-letter-b{color:#fff;animation:bo-from-left .8s cubic-bezier(.2,.8,.2,1) both}
        .bo-letter-o{color:#50caff;animation:bo-from-right .8s cubic-bezier(.2,.8,.2,1) both}
        .bo-spark{width:5px;height:108px;margin:0 -12px;background:linear-gradient(180deg,transparent,#b9f5ff,#258bff,transparent);transform:rotate(18deg);filter:drop-shadow(0 0 10px #39c5ff);animation:bo-spark .7s ease .65s both}
        .bo-brand{margin-top:28px;font-family:'Space Grotesk',sans-serif;font-size:clamp(18px,5vw,24px);font-weight:700;letter-spacing:.12em;opacity:0;animation:bo-rise .55s ease 1.45s forwards}
        .bo-tagline{margin-top:12px;font-size:11px;font-weight:600;letter-spacing:.24em;color:#63d9ff;opacity:0;animation:bo-rise .55s ease 2.25s forwards}
        .bo-line{width:0;height:2px;margin-top:24px;background:linear-gradient(90deg,transparent,#39c5ff,transparent);box-shadow:0 0 12px #39c5ff;animation:bo-line 1s ease 2.5s forwards}
        @keyframes bo-from-left{from{opacity:0;transform:translateX(-90px)}to{opacity:1;transform:translateX(0)}}
        @keyframes bo-from-right{from{opacity:0;transform:translateX(90px)}to{opacity:1;transform:translateX(0)}}
        @keyframes bo-spark{from{opacity:0;transform:rotate(18deg) scaleY(.1)}to{opacity:1;transform:rotate(18deg) scaleY(1)}}
        @keyframes bo-rise{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:translateY(0)}}
        @keyframes bo-line{to{width:min(260px,70vw)}}
        @keyframes bo-splash-out{to{opacity:0;visibility:hidden;pointer-events:none}}
        @media(prefers-reduced-motion:reduce){.bo-splash,.bo-letter,.bo-spark,.bo-brand,.bo-tagline,.bo-line{animation:none!important}.bo-brand,.bo-tagline{opacity:1}.bo-line{width:min(260px,70vw)}}
      `}</style>
      <div className="bo-splash-inner">
        <div className="bo-mark" aria-hidden="true">
          <span className="bo-letter bo-letter-b">B</span>
          <span className="bo-spark" />
          <span className="bo-letter bo-letter-o">O</span>
        </div>
        <div className="bo-brand">B.O ELECTRICAL SOLUTIONS</div>
        <div className="bo-tagline">POWERING THE NEXT GENERATION</div>
        <div className="bo-line" />
      </div>
    </div>
  )
}
