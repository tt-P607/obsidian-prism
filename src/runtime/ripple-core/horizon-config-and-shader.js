// Horizon aura spectrum modes, GLSL shader, and uniform computation
  const DEFAULT_HORIZON_AURA = freeze({ reach: 0.47, prism: 0, surge: 0, speed: 1 });
  const HORIZON_SPECTRUM_MODES = freeze({ default: 0, follow: 0, warm: 1, alabaster: 1, claude: 1, cobalt: 2, iris: 3, amber: 4, mono: 5, graphite: 5, neon: 6 });
  const HORIZON_SEMANTIC_MODES = freeze({ none: 0, 'awaiting-decision': 1, decision: 1, 'error-halted': 2, error: 2, 'long-task-complete': 3, 'complete-jade': 3 });

  const resolveCode = (v, tbl, max) => {
    if (typeof v === 'number' && isFin(v)) return clamp(M.round(v), 0, max);
    const key = tlow(v);
    return Object.prototype.hasOwnProperty.call(tbl, key) ? tbl[key] : 0;
  };
  const resolveHorizonSpectrumCode = (m) => resolveCode(m, HORIZON_SPECTRUM_MODES, 6);
  const resolveHorizonSemanticCode = (s) => resolveCode(s, HORIZON_SEMANTIC_MODES, 3);

  function resolveHorizonDpr(devicePixelRatio = 1, baseScale = 0.72, modeOrDoc) {
    const nRaw = Number(devicePixelRatio), raw = isFin(nRaw) && nRaw > 0 ? nRaw : 1;
    const mode = readPerfMode(modeOrDoc), r3 = (x) => +x.toFixed(3);
    if (mode === 'performance') return clamp(r3(raw * 0.55), 0.5, 0.95);
    if (mode === 'quality') return clamp(r3(raw), 0.75, 2.0);
    if (mode === 'balanced') return raw <= 1 ? clamp(r3(raw * 0.7), 0.5, 1) : clamp(r3(raw * 0.63), 0.7, 1.25);
    const nSc = Number(baseScale), sc = isFin(nSc) && nSc > 0 ? nSc : 0.72;
    return raw <= 1 ? clamp(r3(raw * sc), 0.5, 1) : clamp(r3(raw * M.min(0.68, sc * 0.9)), 0.72, 1.35);
  }

  function detectHostSpectrumCode(canvas, dark = true) {
    try {
      const doc = (canvas && canvas.ownerDocument) || (typeof document !== 'undefined' ? document : null);
      const html = doc && doc.documentElement;
      if (!html || !isFn(html.getAttribute)) return 0;
      const ga = (k) => html.getAttribute(k), ac = resolveHorizonSpectrumCode(ga('data-ag-cs-accent'));
      if (ac) return ac;
      const pal = tlow(ga('data-ag-cs-palette'));
      if (pal === 'warm' || pal === 'claude') return 1;
      if (!dark && tlow(ga('data-ag-cs-light-preset')) === 'alabaster') return 1;
      if (dark && ga('data-ag-cs-dark-aura-style') === 'neon') return 6;
    } catch {}
    return 0;
  }

  const HORIZON_PRISM_STOPS = [[63, 125, 224], [135, 100, 200], [206, 88, 108], [126, 104, 212], [74, 164, 216], [45, 154, 130]];
  const HORIZON_NEON_STOPS = [[38, 191, 235], [59, 122, 245], [138, 94, 235], [201, 87, 184]];
  const HORIZON_WARM_STOPS = [[219, 105, 64], [242, 158, 64], [245, 194, 99], [181, 84, 61]];
  const HORIZON_DAYLIGHT_STOPS = [[37, 99, 235], [124, 58, 237], [234, 67, 53], [217, 119, 6], [2, 132, 199]];
  function linLoop(t, st, o, lin = 1) {
    const n = st.length;
    let f = (t - M.floor(t)) * n;
    const i = M.min(n - 1, M.floor(f)), a = st[i], b = st[(i + 1) % n];
    f = smooth(f - i);
    for (let j = 0; j < 3; j++) o[j] = lin ? M.sqrt(M.max(0, a[j] * a[j] * (1 - f) + b[j] * b[j] * f)) : a[j] + (b[j] - a[j]) * f;
    return o;
  }
  function horizonPrismRgb(t, out, dark = true) {
    return linLoop(t, dark === 2 ? HORIZON_NEON_STOPS : dark === 3 ? HORIZON_WARM_STOPS : dark !== false ? HORIZON_PRISM_STOPS : HORIZON_DAYLIGHT_STOPS, out, dark !== false);
  }
  const GLOW_VERT_SHADER = VERTEX_SHADER;
  const HORIZON_FRAGMENT_SHADER = `#version 300 es
precision mediump float;
uniform highp vec2 uRes;
uniform highp float uTime;
uniform float uDpr,uDark,uIntensity,uPresence;
uniform float uReach;
uniform float uPrism;
uniform float uSurge;
uniform float uSpeed;
uniform float uSpectrum;
uniform float uSemantic;
uniform vec4 uPre0,uPre1,uSpecModes;
uniform vec3 uBaseA,uBaseB,uPrismA,uPrismB,uLightA,uLightB,uSurgeLead,uChimeLead,uHotAnchor,uSemA,uSemB;
out vec4 outColor;
const float PI2=6.2831853,INV_FIELD_NORM=1.1304178;
float hash(highp vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float ign(highp vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
float noise(highp vec2 p){
highp vec2 i=floor(p);vec2 f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.);
return mix(mix(hash(i),hash(i+vec2(1.,0.)),u.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),u.x),u.y);
}
float fbm(highp vec2 p){float v=0.,a=.5;for(int i=0;i<4;i++){v+=a*noise(p);p=p*2.03+17.1;a*=.5;}return v;}
float fbm3(highp vec2 p){float v=0.0625,a=.5;for(int i=0;i<3;i++){v+=a*noise(p);p=p*2.03+17.1;a*=.5;}return v;}
float ss(float a,float b,float x){return smoothstep(a,b,x);}
float cl(float x){return clamp(x,0.,1.);}
vec3 cl3(vec3 x){return clamp(x,0.,1.);}
float lu(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
float halftone(highp vec2 px,highp vec2 res,float y,highp float t,float cell,float msk){
float ps=1./(.55+y);
highp vec2 g=vec2((px.x-res.x*.5)*ps,res.y*log(.55+y));
g.y+=10.*sin(g.x*.007+t*.42)+3.2*sin(g.x*.019-t*.28)-t*1.5;
float dist=length(fract(g/cell)-.5),aa=clamp(fwidth(dist)*1.15,.035,.14),r=.08+.16*msk;
return(1.-ss(r-aa,r+aa*.35,dist))*msk;
}
const vec3 ZENITH_BLUE=vec3(.192,.525,1.),SKY_BLUE=vec3(.361,.776,.988),PRISM_COBALT=vec3(.247,.490,.878),PRISM_IRIS=vec3(.529,.392,.784),DAY_COBALT=vec3(.145,.388,.922),DAY_IRIS=vec3(.486,.227,.929),DAY_CORAL=vec3(.918,.263,.208),DAY_AMBER=vec3(.851,.467,.024),DAY_CERULEAN=vec3(.008,.518,.780),DAY_TERRACOTTA=vec3(.761,.349,.204),ICE_MIST=vec3(.839,.933,1.),WARM_DARK_B=vec3(.851,.467,.341),MONO_DARK_HI=vec3(.847,.878,.929);
highp float sf(highp float t){return smoothstep(0.,1.,fract(t));}
highp vec3 lmix(highp vec3 a,highp vec3 b,highp float f){return sqrt(max(mix(a*a,b*b,clamp(f,0.,1.)),vec3(0.)));}
highp vec3 q4(highp float x,vec3 c0,vec3 c1,vec3 c2,vec3 c3){
highp float a=x*PI2,co=cos(a),si=sin(a);highp vec4 w=1.+vec4(co,si,-co,-si);w*=w*w*.1;
return sqrt(max(c0*c0*w.x+c1*c1*w.y+c2*c2*w.z+c3*c3*w.w,vec3(0.)));
}
highp vec3 blueLoop(highp float x){
highp vec3 i=lmix(vec3(.059,.090,.227),ZENITH_BLUE,.84),c=lmix(SKY_BLUE,vec3(.733,.886,1.),.35);
return q4(x,ZENITH_BLUE,i,SKY_BLUE,c);
}
highp vec3 prismLoop(highp float x){
highp float t=fract(x)*6.,f=sf(t);highp vec3 cr=vec3(.808,.345,.424),ir=vec3(.494,.408,.831),sk=vec3(.29,.643,.847),em=vec3(.176,.604,.51);
return t<1.?lmix(PRISM_COBALT,PRISM_IRIS,f):t<2.?lmix(PRISM_IRIS,cr,f):t<3.?lmix(cr,ir,f):t<4.?lmix(ir,sk,f):t<5.?lmix(sk,em,f):lmix(em,PRISM_COBALT,f);
}
highp vec3 neonLoop(highp float x){return q4(x,vec3(.15,.75,.92),vec3(.23,.48,.96),PRISM_IRIS,vec3(.79,.34,.72));}
highp vec3 warmLoop(highp float x){return q4(x,vec3(.86,.41,.25),vec3(.95,.62,.25),vec3(.96,.76,.39),vec3(.71,.33,.24));}
vec3 daylightInkLoop(float x){
float t=fract(x)*5.,f=sf(t);
return t<1.?mix(DAY_COBALT,DAY_IRIS,f):t<2.?mix(DAY_IRIS,DAY_CORAL,f):t<3.?mix(DAY_CORAL,DAY_AMBER,f):t<4.?mix(DAY_AMBER,DAY_CERULEAN,f):mix(DAY_CERULEAN,DAY_COBALT,f);
}
highp vec3 evalBaseDark(highp float ph){return uSpecModes.x>.5?lmix(uBaseA,uBaseB,.5+.5*sin(ph*PI2)):blueLoop(ph);}
highp vec3 evalPrismDark(highp float ph){
float m=uSpecModes.y;
return m<.5?prismLoop(ph):m<1.5?lmix(uPrismA,uPrismB,.5+.5*sin(ph*PI2+1.1)):m<2.5?neonLoop(ph):warmLoop(ph);
}
vec3 evalInkLight(float ph,float wP){
float m=uSpecModes.z;
if(m<.5)return daylightInkLoop(ph);
float w=.5+.5*sin(ph*PI2),sw=.5+.5*sin(wP);
return m<1.5?mix(uLightA,uLightB,w):m<2.5?mix(DAY_TERRACOTTA,mix(DAY_AMBER,vec3(.635,.247,.141),sw),.45+.45*w):m<3.5?mix(uLightA,uLightB,sw):mix(uLightA,uLightB,.5*(w+sw));
}
vec3 sm(vec3 a,float p){return uPre1.y>.001?mix(a,mix(uSemA,uSemB,.5+.5*sin(p*PI2)),uPre1.y):a;}
void main(){
highp vec2 uv=gl_FragCoord.xy/max(uRes,vec2(1.));
float reach=max(uReach,.01),stretch=uPre1.w,sU=max(uSurge,0.);
bool dk=uDark>.5,cv=dk&&uPre1.x>4.,isP=uSpecModes.w>.5;
highp float y=uv.y/reach,yCut=y-.25*stretch;
if(yCut>(cv?1.78:1.6)+.22*sU){outColor=vec4(0.);return;}
highp float t=uTime;
float fc=cv?ss(.06,.52,uPresence):1.;
highp float topFeather=1.-ss((cv?1.08:1.15)+.14*sU,(cv?1.72:1.58)+.22*sU,yCut);
if(cv)topFeather*=1.-ss(.68,.99,uv.y);
highp float wA=sin(uv.x*5.2-t*.68),wB=sin(uv.x*8.6+t*.46+1.4),cu=.5+.32*wA+.18*wB;
highp float xD=(abs(uv.x-.5)-.33)/.14;
highp float xE=cv?mix(.56,1.,ss(0.,.16,uv.x)*(1.-ss(.84,1.,uv.x)))*(1.+.16*exp(-xD*xD)):mix(.35,1.,ss(0.,.3,uv.x)*(1.-ss(.7,1.,uv.x)));
highp float jW=(wA*.65+wB*.35)*.24,hMin=max(y+stretch*(.36*(-.2975+jW)-.048125),0.);
highp float glowUpper=(cv?(.76*exp(-hMin*hMin*2.75)+.24*exp(-hMin*2.15))*(.78+.4*cu)+exp(-uv.y*4.5)*.18*(1.-ss(.6,1.3,y)):exp(-hMin*hMin*4.)*(.76+.42*cu))*xE;
if (glowUpper * topFeather < 0.0008 && abs(uSurge) < 1e-4) { outColor = vec4(0.); return; }
highp vec2 px=gl_FragCoord.xy/max(uDpr,.5),res=uRes/max(uDpr,.5),p=(px-res*.5)/max(res.y,1.);
highp vec2 q=p+.09*vec2(fbm3(p * 2.0 + vec2(t*.16,0.)),fbm3(p * 2.0 + vec2(3.1,-t*.13)))-.045;
highp vec2 jC=vec2(.24*sin(uv.y*3.8-t*.15)+.16*q.x,uv.y*1.35+.28*sin(uv.x*3.1+t*.22)+.18*q.y);
highp float jut=(fbm3(vec2(px.x/220.+t*.18,t*.11)+jC)-.5)*.68+jW;
highp float h=max(y+stretch*(.36*jut+.11*(fbm3(vec2(px.x/90.-t*.21,t*.14+3.)+jC*1.4)-.5)),0.);
highp float glow=cv?((.76*exp(-h*h*mix(2.75,3.45,fc))+.24*exp(-h*mix(2.25,2.15,fc)))*(.78+.4*cu)+exp(-uv.y*4.5)*.18*(.15+.85*fc)*(1.-ss(.6,1.3,y))*ss(.02,.25,uPre1.z+uPresence*.35))*xE:exp(-h*h*4.)*(.76+.42*cu)*xE;
if (glow * topFeather < 0.0008 && abs(uSurge) < 1e-4) { outColor = vec4(0.); return; }
highp float xQ=uv.x+.055*sin(uv.x*PI2),basePhase=cv?xQ*.85+t*.11+.18*fbm3(q*1.45):px.x/max(res.x,1.)*.9+t*.15+.22*fbm3(q*1.5),pP=0.;
float sW=uPre1.y,eP=uPre1.z,dPM=0.,dB=0.,sA=0.,sDy=0.,cW=0.,cPh=0.;
highp vec3 base=sm(evalBaseDark(basePhase),basePhase);
highp float n=fbm(q*3.+t*.16),fd=(1.-exp(-1.8*glow*(.75+.45*n)))*INV_FIELD_NORM;
if(!dk||eP>1e-4||abs(uSurge)>1e-4)pP=cv?xQ*(isP?.78:1.05)-t*.11+(isP?.06:0.)+.31*fbm3(q*1.75+vec2(t*.06,-t*.1))+.24*y+.1*jut:uv.x*1.18-t*.18+.28*fbm3(q*2.1+vec2(0.,t*.12))+.14*y;
vec3 dPT=vec3(0.);
if(eP>1e-4||abs(uSurge)>1e-4){
vec3 pC=sm(evalPrismDark(pP),pP);
if(eP>1e-4){
float ca=.62+.38*ss(-.36,.38,jut);
if(cv){
highp vec3 pL=pC*pC,cL=base*base;
float pm=ss(0.,1.,eP),bL=lu(cL),pu=.82+.14*ss(.25,.92,uPresence*.55+eP*.45);
float wM = cl((pL.r - max(pL.b, isP ? pL.g * .82 : 0.)) * 1.65);
cL=mix(mix(cL,bL * vec3(1.14, .94, .66), wM * ss(.04, .52, pm)),mix(vec3(lu(pL)),pL,pu),pm);
base=sqrt(max(cL,vec3(0.)));
}else if(dk){float wing=ss(.04,.34,fd)*(1.-.18*ss(.76,.99,fd));base=mix(base,pC,cl(eP*1.45))*(.86+.28*wing*ca);}
dPT=pC;dPM=clamp(eP*1.25*(.45+.55*ca),0.,.78);
}
if(uSurge>1e-4){
float sp=cl(uSurge),xR=(uv.x-.5)*2.,dy=y-(uPre0.y-.15*xR*xR+.06*jut);
float arc=(dy>=0.?exp(-dy*dy*24.):exp(-dy*dy*5.2))*uPre0.x*ss(0.,.22,uv.x)*(1.-ss(.78,1.,uv.x));
sA=arc;sDy=dy-sp*.35;
vec3 sC=mix(sm(uSurgeLead,pP+.2),sm(evalPrismDark(pP+sDy*1.3),pP+sDy*1.3),.62);
fd=cl(fd+arc*(cv?.4:.52));
if(dk)base=cv?lmix(base,min(sC*1.12,1.),clamp(arc*.68,0.,.78)):mix(base,sC,clamp(arc*.78,0.,.85));
dB+=arc*.58;dPT=mix(dPT,sC,cl(arc*.85));dPM=max(dPM,clamp(arc*.82,0.,.85));
}else if(uSurge<-1e-4){
float cp=cl(-uSurge),rx=abs(uv.x-.5),dr=(rx-uPre0.y)/.135,ds=y-uPre0.z;
float ch=(exp(-dr*dr)+.32*(1.-cp)*exp(-rx*rx*18.))*exp(-ds*ds*13.5)*(1.-ss(1.05,1.35,y))*uPre0.x;
cW=ch;cPh=uv.x*1.5+rx*2.-cp*.35;
vec3 cL=sm(uChimeLead,cPh),cC=mix(mix(cL,evalPrismDark(cPh),.22),cL,sW);
fd=cl(fd+ch*.46);
if(dk)base=cv?lmix(base,min(cC*1.08,1.),clamp(ch*.78,0.,.86)):mix(base,cC,clamp(ch*.82,0.,.88));
dB+=ch*.42;dPT=mix(dPT,cC,cl(ch*.8));dPM=max(dPM,clamp(ch*.75,0.,.82));
}
}
float hot=.75*ss(.65,1.,fd);
fd*=topFeather;dB*=topFeather;
float dotMsk=cl((cv?ss(.18,.44,fd)*(1.-ss(.74,.99,fd))*(.88*(.45+.55*fc))*(.34+.66*ss(-.22,.34,-jut)):ss(.3,.55,fd)*(1.-ss(.7,.98,fd))*.8*ss(-.06,.38,-jut))+dB);
float dA = dotMsk > 0.001 ? halftone(px,res,uv.y,t,cv?10.5:7.,dotMsk) : 0.;
float gr=hash(px+fract(t*7.)*91.)-.5,a,da;
vec3 c,dc;
if(cv){
highp vec3 fl=base*base*(1.18+.24*ss(-.34,.36,jut)*ss(.06,.38,fd)*(1.-.14*ss(.76,.99,fd))*(.45+.55*fc))*(1.+.24*hot*(.5+.5*fc))*mix(.94,1.18,cl(uIntensity));
fl/=(1.+.26*fl);
c=cl3(sqrt(max(fl,vec3(0.)))+gr*.015);
dc=cl3(sqrt(max(fl*1.72+vec3(.048),vec3(0.))));
if(dPM>1e-4)dc=mix(dc,cl3(dPT*1.24+.1),dPM*.74);
a=clamp(fd*.7*mix(.78,1.18,cl(uIntensity))*uPresence,0.,.86);
da=clamp(dA*sqrt(a)*.74,0.,.7);
}else if(dk){
vec3 fill=base*(1.+.28*hot)*mix(.92,1.24,uIntensity);
c=fill+gr*.024;dc=min(fill*1.6,1.);
if(dPM>1e-4)dc=mix(dc,cl3(dPT*1.22+.08),dPM);
a=clamp(fd*.56*mix(.68,1.24,cl(uIntensity))*uPresence,0.,1.);
da=clamp(dA*sqrt(a)*.78,0.,1.);
}else{
float wP=uv.x*3.1+t*.48+1.3*n,dW=clamp((.48+.46*eP)*(.58+.42*(.48+.52*ss(-.36,.38,jut))),0.,.94),ePr=uPre0.w;
vec3 pI=sm(evalInkLight(pP,wP),pP),wB=sm(isP?mix(DAY_COBALT,DAY_CERULEAN,.5+.5*sin(wP)):evalInkLight(basePhase,wP),basePhase),iR=mix(wB,pI,dW);
if(sA>1e-4)iR=mix(iR,sm(mix(wB,evalInkLight(pP+sDy*1.3,wP),.68),pP+sDy*1.3),clamp(sA*.85,0.,.9));
else if(cW>1e-4)iR=mix(iR,sm(mix(wB,evalInkLight(cPh,wP),.45),cPh),clamp(cW*.86,0.,.9));
c=cl3(mix(iR,mix(uHotAnchor,wB*.88,sW),hot*.24)+gr*.022);
dc=cl3(mix(wB*.86,pI*.92,clamp(.26+dPM*.68,0.,.9)));
a=clamp(fd*.66*mix(1.02,1.62,cl(uIntensity))*ePr,0.,.84);
da=clamp(dA*(.52+.44*sqrt(a))*ePr,0.,.88);
}
highp float outAlpha=clamp(a+da*(1.-a),0.,1.);
highp vec3 premulRgb=clamp(c,0.,1.)*a*(1.-da)+clamp(dc,0.,1.)*da;
if(outAlpha>.0006){
highp vec2 dp = gl_FragCoord.xy + fract(t * 1.7) * vec2(37., 19.);
highp vec3 d3=vec3(ign(dp)-ign(dp.yx+vec2(11.3,27.1)),ign(dp+vec2(17.1,31.7))-ign(dp.yx+vec2(43.9,7.3)),ign(dp+vec2(53.3,13.9))-ign(dp.yx+vec2(29.7,61.1)));
highp float dF=smoothstep(.0006,.008,outAlpha);
outAlpha = clamp(outAlpha + d3.x * (.85 / 255.) * dF, 0., 1.);
premulRgb=clamp(premulRgb+d3*(1.15/255.)*dF,vec3(0.),vec3(outAlpha));
}
outColor = clamp(vec4(premulRgb, outAlpha), 0., 1.);
}`;
  const GLOW_FRAG_SHADER = HORIZON_FRAGMENT_SHADER;
  let U;
  const _Z3 = [0, 0, 0], _L0 = [.145, .388, .922], _L1 = [.008, .518, .78], _L4 = [.851, .467, .024], _L5 = [.706, .325, .035];
  const _H_BASE_D = [
    [0, _Z3, _Z3],
    [1, [.54, .27, .19], [.74, .44, .26]],
    [0, _Z3, _Z3],
    [1, [.44, .36, .82], [.608, .447, .796]],
    [1, [.82, .545, .2], [.949, .722, .294]],
    [1, [.62, .659, .725], [.847, .878, .929]],
    [0, _Z3, _Z3],
  ];
  const _H_PRISM_D = [
    [0, _Z3, _Z3],
    [3, [.86, .41, .25], [.95, .62, .25]],
    [1, [.259, .522, .957], [.361, .776, .988]],
    [1, [.608, .447, .796], [.71, .56, .96]],
    [1, [.949, .722, .294], [.933, .682, .365]],
    [1, [.62, .659, .725], [.847, .878, .929]],
    [2, _Z3, _Z3],
  ];
  const _H_LIGHT = [
    [0, _L0, _L1],
    [2, [.761, .349, .204], [.635, .247, .141]],
    [3, _L0, _L1],
    [1, [.486, .227, .929], [.31, .275, .898]],
    [1, _L4, _L5],
    [4, [.267, .318, .4], [.416, .475, .569]],
    [1, [.149, .478, .961], [.710, .243, .725]],
  ];
  const _H_SEM_D = {
    1: [[.949, .722, .294], [.95985, .76155, .3591]],
    2: [[.851, .345, .365], [.7866, .301, .325]],
    3: [[.314, .745, .576], [.33186, .75678, .73256]],
  };
  const _H_SEM_L = {
    1: [_L4, [.793, .4102, .0284]],
    2: [[.863, .149, .149], [.77795, .13535, .13885]],
    3: [[.02, .588, .412], [.01496, .5586, .56656]],
  };
  const _HSL = { 0: [.361, .776, .988], 1: [.933, .682, .365], 5: [.847, .878, .929] };
  const _HCL = { 0: [.839, .933, 1], 1: _HSL[1], 5: _HSL[5] };
  const _HHA = { 0: [.19956, .36224, .92312], 1: [.635, .247, .141], 5: [.267, .318, .4] };
  const _HG3 = 'baseA,baseB,prismA,prismB,lightA,lightB,surgeLead,chimeLead,hotAnchor,semA,semB'.split(',');
  const _uCap = (k) => 'u' + k[0].toUpperCase() + k.slice(1);
  let _wp = null, _convMode = false;
  const _n3 = (v) => {
    const a = isA(v) ? v : typeof v === 'string' && (v = v.trim()) ? (parseCssColorToRgb(v) || v.split(',').map(Number)) : 0;
    if (!a || a.length < 3 || !a.every(isFin)) return 0;
    const k = a[0] > 1 || a[1] > 1 || a[2] > 1 ? 1 / 255 : 1;
    return [_c01(a[0] * k), _c01(a[1] * k), _c01(a[2] * k)];
  };
  const _wpN = (r) => {
    if (!r) return null;
    if (r.mono) return { m: 1 };
    const c = (isA(r) ? r : r.colors || []).map(_n3).filter(Boolean);
    while (c.length && c.length < 4) c.push(c[c.length - 1]);
    return c.length ? { c } : null;
  };
  function computeHorizonUniforms(dark, presence, prism, surge, speed, spectrumCode, semanticCode, cp0, convMode) {
    if (typeof cp0 === 'boolean' && convMode === U) { convMode = cp0; cp0 = null; }
    const wp = _wpN(cp0) || _wp, isConv = convMode !== U ? !!convMode : _convMode;
    const sp = surge > 1e-4 ? _c01(surge) : 0, cp = surge < -1e-4 ? _c01(-surge) : 0;
    const p1m = sp > 0 ? M.pow(1 - sp, 1.45) : cp > 0 ? M.pow(1 - cp, 1.35) : 1;
    const sc = wp?.m ? 5 : clamp(M.round(Number(spectrumCode) || 0), 0, 6), semId = M.floor((Number(semanticCode) || 0) + .001);
    const bd = _H_BASE_D[sc] || _H_BASE_D[0], pd = _H_PRISM_D[sc] || _H_PRISM_D[0], ld = _H_LIGHT[sc] || _H_LIGHT[0];
    const semPair = (dark ? _H_SEM_D : _H_SEM_L)[semId < 1.5 ? 1 : semId < 2.5 ? 2 : 3];
    const hu = {
      pre0: [sp > 0 ? M.sin(sp * M.PI) * (1 - .32 * sp) : cp > 0 ? M.sin(cp * M.PI) * (1 - .28 * cp) : 0, sp > 0 ? 1.15 * (1 - p1m) : cp > 0 ? .04 + .43 * (1 - p1m) : 0, cp > 0 ? .7 * p1m + .04 : 0, M.pow(_c01(presence), .68)],
      pre1: [semId + (isConv ? 8 : 0), semId > .5 ? _c01(1 - (semanticCode - semId) / .98) : 0, sc === 5 ? prism * .28 : prism, .6 * (1 + .08 * (speed - 1))],
      modes: [bd[0], pd[0], ld[0], sc === 0 ? 1 : 0],
      baseA: bd[1], baseB: bd[2], prismA: pd[1], prismB: pd[2], lightA: ld[1], lightB: ld[2],
      surgeLead: _HSL[sc] || _HSL[0], chimeLead: _HCL[sc] || _HCL[0], hotAnchor: _HHA[sc] || _HHA[0],
      semA: semPair[0], semB: semPair[1],
    };
    if (wp?.c) {
      const cs = wp.c, a = cs[0], b = cs[1], c = cs[2], d = cs[3], mul = (v, k) => v.map((x) => M.min(1, x * k)), mw = (v, w) => v.map((x) => x + (1 - x) * w);
      const lk = a[0] * .2126 + a[1] * .7152 + a[2] * .0722 > .76 ? .76 : 1;
      hu.pre1[2] = M.max(prism, .36);
      hu.modes = [1, 1, 4, 0]; hu.baseA = mul(a, .86); hu.baseB = mul(b, .92); hu.prismA = c; hu.prismB = d;
      hu.lightA = mul(a, lk); hu.lightB = mul(b, lk); hu.surgeLead = mw(a, .35); hu.chimeLead = mw(d, .45); hu.hotAnchor = mul(c, .72);
    }
    return hu;
  }
