export function SplashScreen() {
  return (
    <div className="bo-splash" role="status" aria-label="B.O Electrical Solutions loading">
      <style>{`
        .bo-splash{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;overflow:hidden;background:radial-gradient(ellipse at 50% 42%,#172f50 0%,#081426 58%,#040b15 100%);color:#fff;animation:bo-splash-out .32s cubic-bezier(.4,0,.2,1) 1.35s forwards;will-change:opacity}
        .bo-splash:before{content:"";position:absolute;width:min(78vw,390px);aspect-ratio:1;border:1px solid rgba(212,175,55,.18);border-radius:50%;box-shadow:0 0 55px rgba(212,175,55,.09),inset 0 0 55px rgba(212,175,55,.05);animation:bo-ring .9s ease-out .12s both}
        .bo-splash-inner{position:relative;display:flex;flex-direction:column;align-items:center;text-align:center;padding:24px}
        .bo-mark{width:clamp(116px,30vw,146px);height:clamp(116px,30vw,146px);display:flex;align-items:center;justify-content:center;gap:10px;position:relative;border-radius:32px;background:linear-gradient(145deg,#193858,#071323 78%);border:1px solid rgba(223,189,104,.85);box-shadow:0 18px 48px rgba(0,0,0,.35),0 0 32px rgba(212,175,55,.12),inset 0 0 0 5px rgba(255,255,255,.025);font-family:'Space Grotesk',sans-serif;font-size:clamp(66px,18vw,86px);font-weight:700;line-height:1;letter-spacing:-.09em}
        .bo-letter{display:block;text-shadow:0 0 28px rgba(49,159,255,.42);will-change:transform,opacity}
        .bo-letter-b{color:#f7f3e8;animation:bo-from-left .52s cubic-bezier(.16,1,.3,1) both}
        .bo-letter-o{color:#dfbd68;animation:bo-from-right .52s cubic-bezier(.16,1,.3,1) both}
        .bo-spark{position:relative;width:5px;height:108px;margin:0 -12px;background:linear-gradient(180deg,transparent,#fff0b5 22%,#dfbd68 52%,#a77a27 78%,transparent);transform:rotate(18deg);filter:drop-shadow(0 0 8px #dfbd68);animation:bo-spark .42s cubic-bezier(.2,.8,.2,1) .28s both}
        .bo-spark:after{content:"";position:absolute;left:-9px;top:34%;width:23px;height:35px;background:#fff0b5;clip-path:polygon(48% 0,100% 0,65% 43%,100% 43%,20% 100%,40% 55%,0 55%);filter:drop-shadow(0 0 8px #dfbd68);animation:bo-flash .5s ease .3s both}
        .bo-brand{margin-top:28px;font-family:'Space Grotesk',sans-serif;font-size:clamp(17px,4.8vw,23px);font-weight:700;letter-spacing:.1em;opacity:0;animation:bo-rise .32s cubic-bezier(.16,1,.3,1) .48s forwards}
        .bo-tagline{margin-top:11px;font-size:10px;font-weight:600;letter-spacing:.2em;color:#dfbd68;opacity:0;animation:bo-rise .32s cubic-bezier(.16,1,.3,1) .72s forwards}
        .bo-line{width:0;height:2px;margin-top:22px;background:linear-gradient(90deg,transparent,#dfbd68,transparent);box-shadow:0 0 12px #dfbd68;animation:bo-line .4s ease .88s forwards}
        @keyframes bo-from-left{from{opacity:0;transform:translate3d(-64px,0,0) scale(.92)}to{opacity:1;transform:translate3d(0,0,0) scale(1)}}
        @keyframes bo-from-right{from{opacity:0;transform:translate3d(64px,0,0) scale(.92)}to{opacity:1;transform:translate3d(0,0,0) scale(1)}}
        @keyframes bo-spark{from{opacity:0;transform:rotate(18deg) scaleY(.05)}to{opacity:1;transform:rotate(18deg) scaleY(1)}}
        @keyframes bo-flash{0%,100%{opacity:0;transform:scale(.6)}35%{opacity:1;transform:scale(1.15)}65%{opacity:.75;transform:scale(1)}}
        @keyframes bo-rise{from{opacity:0;transform:translate3d(0,12px,0)}to{opacity:1;transform:translate3d(0,0,0)}}
        @keyframes bo-line{to{width:min(250px,70vw)}}
        @keyframes bo-ring{from{opacity:0;transform:scale(.78)}to{opacity:1;transform:scale(1)}}
        @keyframes bo-splash-out{to{opacity:0;visibility:hidden;pointer-events:none}}
        @media(prefers-reduced-motion:reduce){.bo-splash,.bo-splash:before,.bo-letter,.bo-spark,.bo-spark:after,.bo-brand,.bo-tagline,.bo-line{animation:none!important}.bo-brand,.bo-tagline{opacity:1}.bo-line{width:min(250px,70vw)}}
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
