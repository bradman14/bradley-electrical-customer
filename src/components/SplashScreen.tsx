export function SplashScreen() {
  return (
    <div className="bo-splash" role="status" aria-label="B.O Electrical Solutions loading">
      <style>{`
        .bo-splash{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;overflow:hidden;background:radial-gradient(ellipse at 50% 42%,#172f50 0%,#081426 58%,#040b15 100%);color:#fff;animation:bo-splash-out .2s ease .88s forwards;will-change:opacity}
        .bo-splash:before{content:"";position:absolute;width:min(76vw,360px);aspect-ratio:1;border:1px solid rgba(212,175,55,.18);border-radius:50%;box-shadow:0 0 38px rgba(212,175,55,.07),inset 0 0 35px rgba(212,175,55,.035);animation:bo-ring .42s ease-out both}
        .bo-splash-inner{position:relative;display:flex;flex-direction:column;align-items:center;text-align:center;padding:24px}
        .bo-mark{width:clamp(108px,28vw,136px);height:clamp(108px,28vw,136px);display:flex;align-items:center;justify-content:center;gap:9px;position:relative;border-radius:29px;background:linear-gradient(145deg,#193858,#071323 78%);border:1px solid rgba(223,189,104,.85);box-shadow:0 14px 38px rgba(0,0,0,.3),0 0 24px rgba(212,175,55,.1),inset 0 0 0 4px rgba(255,255,255,.025);font-family:'Space Grotesk',sans-serif;font-size:clamp(62px,17vw,80px);font-weight:700;line-height:1;letter-spacing:-.09em}
        .bo-letter{display:block;will-change:transform,opacity}
        .bo-letter-b{color:#f7f3e8;animation:bo-from-left .38s cubic-bezier(.2,.8,.2,1) both}
        .bo-letter-o{color:#dfbd68;animation:bo-from-right .38s cubic-bezier(.2,.8,.2,1) both}
        .bo-spark{position:relative;width:4px;height:92px;margin:0 -11px;background:linear-gradient(180deg,transparent,#fff0b5 22%,#dfbd68 52%,#a77a27 78%,transparent);transform:rotate(18deg);filter:drop-shadow(0 0 6px #dfbd68);animation:bo-spark .3s ease .12s both}
        .bo-spark:after{content:"";position:absolute;left:-8px;top:34%;width:21px;height:31px;background:#fff0b5;clip-path:polygon(48% 0,100% 0,65% 43%,100% 43%,20% 100%,40% 55%,0 55%);filter:drop-shadow(0 0 6px #dfbd68);animation:bo-flash .32s ease .14s both}
        .bo-brand{margin-top:23px;font-family:'Space Grotesk',sans-serif;font-size:clamp(16px,4.4vw,21px);font-weight:700;letter-spacing:.085em;opacity:0;animation:bo-rise .24s ease .25s forwards}
        .bo-tagline{margin-top:9px;font-size:9px;font-weight:600;letter-spacing:.18em;color:#dfbd68;opacity:0;animation:bo-rise .22s ease .36s forwards}
        .bo-line{width:0;height:2px;margin-top:18px;background:linear-gradient(90deg,transparent,#dfbd68,transparent);box-shadow:0 0 9px rgba(223,189,104,.7);animation:bo-line .28s ease .42s forwards}
        @keyframes bo-from-left{from{opacity:0;transform:translate3d(-34px,0,0) scale(.96)}to{opacity:1;transform:translate3d(0,0,0) scale(1)}}
        @keyframes bo-from-right{from{opacity:0;transform:translate3d(34px,0,0) scale(.96)}to{opacity:1;transform:translate3d(0,0,0) scale(1)}}
        @keyframes bo-spark{from{opacity:0;transform:rotate(18deg) scaleY(.15)}to{opacity:1;transform:rotate(18deg) scaleY(1)}}
        @keyframes bo-flash{0%,100%{opacity:0;transform:scale(.7)}40%{opacity:1;transform:scale(1.08)}70%{opacity:.7;transform:scale(1)}}
        @keyframes bo-rise{from{opacity:0;transform:translate3d(0,8px,0)}to{opacity:1;transform:translate3d(0,0,0)}}
        @keyframes bo-line{to{width:min(220px,68vw)}}
        @keyframes bo-ring{from{opacity:0;transform:scale(.9)}to{opacity:1;transform:scale(1)}}
        @keyframes bo-splash-out{to{opacity:0;visibility:hidden;pointer-events:none}}
        @media(prefers-reduced-motion:reduce){.bo-splash,.bo-splash:before,.bo-letter,.bo-spark,.bo-spark:after,.bo-brand,.bo-tagline,.bo-line{animation:none!important}.bo-brand,.bo-tagline{opacity:1}.bo-line{width:min(220px,68vw)}}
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
