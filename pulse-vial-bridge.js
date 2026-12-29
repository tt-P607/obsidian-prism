// Context slice breakdown, physical vial overlay & 5h/weekly quota popover bridge (Ch13).
// Delegated runtime lives in vendor/pulse-dashboard/pulse-vial-runtime.js + telemetry-shared-state.js.
// The compact CSS/locale block and pace helpers below remain inline to keep standalone VM & contract tests green.
(function (r, f) {
  if (typeof module === 'object' && module.exports) {
    module.exports = f(
      r,
      require('./vendor/pulse-dashboard/capsule-skin.js'),
      require('./vendor/pulse-dashboard/side-question-cid.js'),
      require('./vendor/pulse-dashboard/telemetry-speed-card.js'),
      require('./vendor/pulse-dashboard/pulse-vial-runtime.js')
    );
  } else {
    r.__agCsPulseVialBridge = f(
      r,
      r.__agPrismCapsuleSkin,
      r.__agCsSideQuestionCid,
      r.__agCsTelemetrySpeedCard,
      r.__agCsPulseVialRuntime
    );
  }
})(globalThis, function (G, K0, S0, SC0, RT0) {
  'use strict';

let N=null,Z=s=>s.split('|'),[T1,SP,DV,V0,GM,C5,EM,ST,j,D,N1,T2,G1,TU,FC,CH,A3,A4,TC,D1,CX,QT,PT,FS,HD,CL,CP,WW,SK,BK,EB,MK,A1,QS,QC,CC,TT,PL0]=Z('true|span|div|vial|gemini|claude|—|style|pv-|data-|conversationId|maxTokens|getMetrics|taskUsage|firstChild|childList|attributes|attributeFilter|textContent|getDebugState|context-|quota-|pointer|flex-shrink|hidden|click|/compact|weekly|agCs.pulseVialMode.v1|__agCsPulseBridgeInst|__agPulseExternalBridge|__agPrismMetrics|aria-|querySelector|quotaContext|connection|transport|__agCsPulseCardLayout'),[DW,DT,H2,K,LY,P,CI]=Z('warn|dragging|has-quota|ag-cs-|layout|ag-pulse-|cascade-id').map(x=>D+x),VL=V0+'-',[PM,PD,PE]=Z('move|down|enter').map(x=>PT+x),FW=Z('five|week'),[SA,IA]=Z('pulse-style|pulse-injected').map(x=>K+x),S1=`[${SA}="1"]`,C1=`[${CI}]`,AC=P+'vial-mode',CW=P+'card-width',HA=Z('mode|motion|light|preset|crit|pal|accent|corners|warn|wp').map(x=>D+'pv-'+x),[AH,AM,AL,AP,AR,AK,AA,AO,AW,AV]=HA,KS=Z('motion|light-preset|telemetry|palette|accent|corners|code-font|target-fps|lang|ignore-rm|win-blur|theme|telemetry-speed-card|telemetry-card-order|telemetry-metrics|telemetry-vial-mode').map(x=>K+x),[MO,LP,TL,PL,AT,CN,,TF,LG,IR,WB]=KS,A2=A1+'pressed',TI=t=>`[${D}testid="${t}"]`,I0=Z(CX+'percent|tps|'+CX+'tokens|'+CX+'model|'+CX+'summary|five-balance|week-balance'),PV='scheme:scm,page:pg,background:bg,card:cd,card-end:ce,foreground:f,chip:ch,muted:mu,subtle:mu,label:lb,hover:hv,hover-text:f,accent:ac,emphasis:em,border:b,separator:d,track:t,control:ct,control-text:ch,menu:mn,selected:sl,ring:ac,ring-track:rt,dot:dt,success:ok,warning:wn,danger:er,shadow:sh,font:ui,font-mono:mo'.replace(/([^,]+):([^,]+),?/g,'--pulse-$1:var(--$2)!;'),_X=(s,f="$&<?DGHKLNOPQTVWYZ^_",o='',i=0,g=c=>(c=s.charCodeAt(i++))-32-(c>34)-(c>39)-(c>92)-(c>96))=>{for(;i<s.length;){let k=f.indexOf(s[i++]),l,d;if(k<0)o+=s[i-1];else for(l=k<5?k+3:k<18?k-1:g()+4,d=k<5?g()+1:(k>17?k-18:0)*8281+g()*91+g()+1;l--;)o+=o[o.length-d]}return o},[CSS,U0]=Z(_X(":host{--scm:dark;--ez:cubic-bezier(.22,1,.36,1)$@ls^1 @&%O Cui:Inter,system$1,-apple-?2,\"Segoe UI\",sans-serif$Zmo:var(--ag-cs$0no-stack,\"JetBrains M$7\",\"Cascadia Code\",ui<Pspace,SF&F-Regular,O :G!ecr:10px$+d$+4<+bf:blur(22px) saturate(145%&Tpg:#0a0c12&M&.e1118&pd:#13172&;ce$.71c2<;:linear-gradient(160deg,#12151ff5,#0b0d13faG!*b:#f< 14$/spO 0a&0:0 18px 46$%#000<7h:&,9$,f:#eef1f7$-tO ]1$/d:rgba(255,N $.06H#v$bdae2f0db$0mu:#94a0b6bG#+lb:#b8c2d4dG!&hvO yH#VO!+0c$0ac:#3186fG%|em:#5cc6f&;g0:#1b49b&Wd$W64748G!6ok$U4d39G!$wn$s59e0&;er$.8717G#+m$;0f121afG!^slN!02&Yr$u94a3b836$0pulse-schemeL(Iscm)!O <pagN :pgQ 9backgroundD?bT ?carN 9cdY 9-eO UceQ =foreV ufT ZhipD8chQ 9muteN QmuQ :subtlN#$V ;labelD:lbQ :hoverD:hvZ :-text^1!baccenN :acQ ;emphasisD=eT$ibordO!3T!KseparatoN =T$NtrackD9tT$-ontroN#?c^1 <T#(W$PenuD9mnV!MlecP$mslQ =ring^2#[&9V!lrT!PdoN!GdT 8succesN$4okQ <warnP!1wT!gdangO$OerT shadowD;sT#VfoO%]uiY 9H01D>mo$>}@supports(animation-timG#Nfunc&1L/2(0,1)){N3-lsP 9.38,.8G2_01&%28&&0$&)}}<R([data-pv-light=\"1\"])L3u<3K18noneL1!f4f7fG--G1!K./L1!F< L1!f6f9H.-cQ :bK/^15,23,42,.135G/[L0fL0a2px G0^Y M07),0 G2s 3&%-O E30,58,1G#X14&F&!1^1 eH0osh^/!L4&9fH/972G1wtZ D08H!qL1jQ ]N1f1e293N1d47556G/rG1b334155K1_<a37,99$dG2I8<cG1jN$iG1h2563e&.G1h0284cG3=H1hd4edG1!G1Y0596H!-G1Yea58H2LG1Ydc262G1,G1YO%4sl^/!G12G!GrL#[30,41,59,.22)^8&}O 4prese$5alabasterK(<H(%5f2H#.H(%af8f3^5(%3e^5(%42,32,20N%V^/&xP BT&x&DP&x68,5<H^2&wQ dV&wZ!@f:#1c191K7WZ ]V&wQ ]N&w29252G8uG&w57534G+:G&w44403H#kG&]6f4e&;N%CP nP%C:no^4,GP%Ial=\"warmP%A110f0dL%A1614K8cG;HG#AG(&G%A211d1G(N^9;H<QG;H12100eP;H5efe6<n$zD/0K$Kf2edeG#mG#ze5dddP:Ya89f91O:Ycbbba&.G)]17G!rf8Z)-corners=\"sharpK#Rcr:6N>P9px^8 ToftO SL>{$TG=3V Ulayout=\"blocked&TposiH1Cfixed!;left:-9$ px!;topP .width:0!;heG%W&+min-O 8maxT .rgin&+paddG4,$,G8Aflow:hidden!;visibilityO 4poiGBw-eventsH1r!^=#0>.bar{disp$=T S,&:,.G;_,.pv-h?(tl<(ft{H4cfamilyP5$;<7$0ia$)numeric:tabGC+&1s}.quota-row-top strong,D7usage$cl,#cachG9!ver$5,#latest-GC<K!B^<!,G&>bH!tcb>i<*btn,.H8_D(&9languG!;opG&%s^0 3 P 3butto$h$ptr$i$)seg<)cmp$)ac$Fadge<5&0<*qtab$}D+?*H$q&*O :s$uG#J-pill,#openK#~,.upd&:trigge$YK$>seH8F D0K#F#plugi$[?Tdialog footer K#,{K=w-G,bus:H)HT.,.icons-only)Q.=^0(=){flex-shrink:0!}H(Mgap:2px;align-items:G?ger;&PH(g<K .GAd<g<6;wh$O-HI,$2wrap;QC=tran$=r$n!;L@&0&+G!HH<H&hO+R2G,bO+0 5$/W#e&3G/Z-DR1G-kH(Zsize:11$0colO@sch);G#G3.&[O,#H+yle!^@*E;H#-K-nP#C .15s,H!/<,Q$+:is(:HCS,[&{-expanded=\"trueG.dQ$0^1Il5)!V#.f^97q) ^[!?Q;Y5)K&f?oL,xK,HwK$}600T C.dim{T!pmu);opacG/b.66Q%K9G%2T ^K#5i18n=\"H-n\"]{P ]2Q L?KG/T=\"speG)h>span:lastGHrldQ [T!;GP5^6*l) G$=^7!&&>svg,.H$;s),^/ KL!}N K:firN!U$N&>-total,G$6^2 conGGG$e.D,KJ;),Y&Emode=\"baG<z #N MGF|,O /&v?RagLE?vial<^]H#UO LL.LN 0note)N.y<= K12HL}cast^D!,L!j>G0<rail,H$q$.bwQ15G0XP0a)[K5e]^25*^2%jQ*3&>N b)~^1 5P87relativeL7L-H8@6^:&w^J!.::beG$;{H$6nt:\"·\";O!BabsoluteL9ZG/_G9V50%K.3$[mK0IG6.(-$:,&%)V-8V+F32^29%L#8.narrowK#.H2D1O#TV =L26P15G!c^3+)T$+P z3^8 AD~K;WGYoQ;u<0N2[&-O!G;justifyHP2G$XL47Z<$Z01H*,Y*dT/j$9icP@{LV(v-tint,LVy) ?8used-angle,GAD),OPG 0)L:6V)PL>OG?IN#AV3}K!|T5pNS,T5binsetLF$1G0PH[G6^2&AQ75^:-aL<+^8 DW%lG%gH,MQ#JinH6lG!6!L#h>iO ?H9AN#_100%L#wO$qpct,G)mP&UH#ET#xZEM9HEL?eg0N%2Z%b^/5mcriN5lO&aperG(>L@|L5+?SGTk<PV4wwn)}KAR^D0},.G#0pHWBQ?NguideT) L9y)!H#fdrop-filtPYGfG&fH;RG&XsolidL)1GYd^5(#0DDspN$6s^09%^J#:{H!/izG+zL<Q$3N=7N<^?~cr,G-VG8~&w::-webkit-scrollG-YK&KG&IP*_^7 O-thumbT$ENbrdY!FK@k#H7NH#;OD|$-L!;min(328px,calc(100vw - G?())}@keyframes pv-in{0%O900^21_XP-kcx,G#d) s$}e(0.95)}G*DO e1^L eGYQW!WsubV!XY!$}}^E&(O!M-oriGK!N#y%G#x8GkO^44<^1!uT@wH$u .2sL)#ez),L22H6[Y <L## .14s ease-in,O!<W 8L.6?6allow-$4crete^E#cY8NO_<:H&D .2O!dls) G(pw$rs^E!#O:D^[(.^/1^G!i=\"KhZV/D^<&;L-~H3(^P%~N%M120mL%7outO%8?8Y%9^g#$^:%Z$oY!YQ%[^g!F^W%~;Q%(^6!Soff^H!P^07GV hNPn^= GP<RP$[KM&P&J-dGvP&;0ms!T#4!^D*F=\"&,\"]T1/96^41/PWH1Ga313&%<+GN$KX/N>-8$S^F!HH:OT!G0$_^E!G^E#R]>.hea<]KHnof-type{cursor:grab;userLoNK+oGA)GDX^[!)?Qdragg$=L:8P!<b$6W!&O kOJ%heroO=&grid!;&&-tem$4tGY(lumnsG$NmaxGnAfr) auto^2TNG#BG?]G@QPD00<1LGBbottom:7PSXD3Z:ed)^B#(&7roKL8{H#%area:1/1T_BV;#lbL]>QPi^C!0pv-actsV!-2OE2self:endOaE^C xO EG&CL#-K%):1/-1K%Crow:2QbOG7>Nc#fitNFRO%(G)iQ$sQWM^0?7HDb^5>z^3$G:500 10GBY/1.35DOGb(ZEtH#DO 6ellipsiY6A^C$(:emptyVG?HDkH%D^1E,^6)@GK=TNMG)n<lcmp{N.>0V)cP$XQ$1_$!l6bT$cD61fV$GwnL$G600 HVx/1Q$CL,CLHTN!RKY!V@UK!!38<Dbtn^5!w8HCO6HG0L+~^9&:^5&k^>DJYD@PP-9T&~Y#U^E%]W#~^1b=N#n^0RT\"L*]WDNZ*O0%^0#demV#dG/5GsP_$)eb8Td-K!DK1HQ3~O!U^/!!ac^/!!HN+KK)99O#<K_Q^6!&QD<L#=K%;L!m52V)0K!!1f}KY,N(-4ZM&^HO~5,N 9&!<8N(GL!+>iT#j^DN%ac) 58%D/em)GIhKLYNj@K6=YidGfl^r)~N+6G9v7GJiV!PL%VL7tL,6^1%@47^0!Ghv)N q^4N}V#I8G9uQ P^4lUG&$Wi^KLd-N! N QGZx^06fO#YK-n0N0A<OHY_G_Z^0pQstylGcegGW<Ool)OZOGY5^4(c^5%f}V vY#PH%<^DqkG!NT!LH2-Z[~^2#?^1 rT!XZ!*)KjhpressPjg^AsYW Y&X]^0-isl^/1,^@)_H-~GeHPd Wb]G#xH&3H%SL<U&-N9FV_#H/!G&oN%AKYF^0(BN2F^62?^4_nH!vwellLB]HZDT%p0T(@P!N:&*VrjW!G&%-dirKv%:K<+^68[PcH_7#k^3H5has-Hj8<EHGoH#6V7W< 06^6*=dN*WN*/HECNWv)GEGpxP,4G4G$2H$G^4|wO**V@Q500WuK.2W gT%5^7&$base&i^/&&H7@-betweenD|QgnHYSL^upanQ!q9Y!p6G!petGct&w&b.06emP9M5N##VsoPw[ZC6&NsloKa>cvL#SGJjPxzG;z_*$R&?VJS&BP8IO$1Hd&K=2vNGlT=HV%IH=|Qu54^:w4NoxL$BL&<)Lc0_-0u62P<]1K98wOA(^9*XN>CLEWG([K=6<gtrk^1o~L$ K?)OL^$-V!6&}Kf[^YigG-7Hie^:9eH#XYfEH+zG#*^1 |<f8&gLAf8f<hsegN;XH*M^9:XG,i4K[h_# a 78%Nm1scOha^2^ V]eKR[H}~^2CfsegQ>6$/L.S&4KNb?d:bH1cness(1_!2<V QacG%p?RQphK|*$Jth^63@85%K3@Q3?P3>W8+N$_c^3skL.AO*F78OQf_: cY W92}VIaGLA{L)cH3BGt6WJ= ^/ RP2:sum$_yT-{K)}^=.p-.02em^H!.tokensH!-YLgL&hmo^/wOK:7K|/Gj!GLM,#?1sibling_%,})L#pH=6TS$N=U^;>(}.spot-doGAuVEJ7O+VacL!V_1.o)L=-^GB=O-nH,]Q%%Q0LZ%6YPD^8!SL(F$,=\"ok\"GnmTBV_#P#45WFw<614V!,ok^E!,tG!m^0rvYH8K*h5VCvOOG^D!/low\"]_$#(^= Lexhaust$PQ L?BGuCicalN@ V#!er^/#!_!S*61W#!<620_%7$detailsT)+GBnQ)h_33q_(4sKqGmeter_54*_%4nprogGAP?f)N2!HIG^RKX4Z4[T!~_+(vactualK>MHCz*=\"_#N \"]_$55N 8_$NT$9K#Os_+/a^HL@62WL@Y-7_!#YG26T${?=,dl.stats-GZp>divH!j.G9?G.{),#_#;Xentry,.colGKWGg<$Iice^=%<vers$Ns&}N-9^7@73G@7^L-^N(YN#:T!vO?)G:HG>n^BFjV r^0XBOMsW*H<&-mix(in srgbQ%R4O%Rb)G0n?~G1zN)9_#8%^1);}V%SH%~G5k^@%k^G%IV$4G3)^7E-Y!<O!4O eYICN3[dasheTfKtaskGqDagG8EW.4m^0en_(?m^/N#^/!t^:%<34%T<o))}V(+ZQ4_)@~O!>4O(G^J!>6Q&YT&?^: V13W!uZNZZ$5Q!v^0)X^:!/22Y!/V)}P8#.scopeG-,_$FYLJ%WEZ85G<ZY-Z^69kG9*9G?,_,DpO%!GX?^3)6Q!xZ _^2XP^8-zGXOG0:L&eG)Nbo_!%I^2+.){_)L,_&B<Y@;Ggo_4(udr,1GsCN ?_4*x_3h@W&W_C+A0_!$4 80L4|a_)Ur&14!^J#g:_!D@drop_/B>5,8,15HJC_0-Y_!p5_!%c_(p425%_;Cs^f!^_(C|3^6!_6px_7#9L{)^X!RT!4L{4^2 X_M14^4 h #D0icOac^IdBT)OG,!^<!*O<;fG1_^R:GQ:C^5!2_,OUT3xG|=HIiqt^FQ!^1aB<dhW d^A[hVVbNK#K!@Gn7:On<qtitTdH^Js|NMD?g_.KI_:OGfKNKHd2P^!W^;YJ$Pq<Lss.2^<suqrowP#:^=%/HHQO XV~U^5~T4G8)1fr^;~O8N xlbl_/N8Y]]^5rsGDX^0VW?<s^1QPH12:0H!^H; ^1Sh4QShO#b^2Uqqs^@+$#d97706L*vwnHoZ^1 w2^K w_!kpDwerO wval^>b(_@Uc_.VT_1X@HQOH&/:HV,Q^q7G@N_&M-{<F_##/H(_start^FxRW]/N?ZVg}H9K_I!Cd_0KZZPPWe935_AcL_EQi_+QTO HakKY<Vbz_&foNT,^;=3|.pHrWQ6@aG1NP(862% 20G98at 50% 0%_#Zj^1>}_*~%) 7W?)W .T RP!DH)3G6rGViT!]_+_KOTrG#N2GBS0$Yliv_!|0^8V?_+|<)}.G]qGq1NqkyG*}N?U^5&c?g?>O=PWv|G2bDwKq}_%~cKq~:afteOI<KpvT h?3V#.${^7DmW%)55W%*}._!YRKN~G,lO!{L_r_)lsG?oK^>N(CN F&;!}.metricO77G49_!u;^7@F^;$=H.B^9/418H/5^<#efore?c) 3NGa?<G+@)W(j?4^8AXNqBdN#W+D)NDYHdJ^<#Q}.valuL7b_+nwN!z$9monoY#3GJzQ,?Hmt^0bd3em}.Ghu^B%&^0/d?@KWY^1)cP0HK7csegV)o^=ynL+NL*7^:EUL${14}K+e_#!Hti^0AUHBj1GBkQDK40%^71v^/(u^=!I2,$3GQh4G/hV#4<XG&,heatH=j,.char?-Y*Q2Q+JV*+^:!oseparatoH!r^@N+Q)l_!)HW- N%.TME_*nYG!UV!p^B![^/D%G/cle tdHUs_*h$)^S*=NS9intro-done,O#5_9s>!}").replace('@PV@',PV).replace(/!/g,'!important')),L0=Z('实体试管,實體試管,Vial,試験管,시험관,Tubo,Fiole,Gefäß,Tüp,Ống đo,Frasco,Колба|极简长条,極簡長條,Bar,スリムバー,슬림바,Barra,Barre,Leiste,Çubuk,Thanh,Barra,Шкала|系统与规则,系統與規則,System & Rules,システム規約,시스템·규칙,Sist. y reglas,Syst. & règles,Syst. & Regeln,Sistem ve Kurallar,Hệ thống & Quy tắc,Sist. e Regras,Система и правила|对话消息,對話訊息,Messages,会話履歴,대화 기록,Mensajes,,Nachrichten,Mesajlar,Tin nhắn,Mensagens,Сообщения|工具输出,工具輸出,Tool Output,ツール出力,도구 출력,Salida,Outils,Ausgabe,Araç Çıktısı,Đầu ra công cụ,Saída,Вывод инстр.|配额,配額,Quota,枠,할당량,Cuota,Quota,Kontingent,Kota,Quota,Cota,Квота|模型配额,模型配額,Model Quota,モデル枠,모델 할당,Cuota,Quota,Kontingent,Model Kotası,Quota mô hình,Cota do modelo,Квота модели|即将刷新,即將刷新,Resetting soon,更新中,곧 갱신,Pronto,Bientôt,Bald,Yakında,Sắp làm mới,Em breve,Скоро сброс|已填入,,Inserted,入力済,입력됨,Insertado,Inséré,Eingefügt,Eklendi,Đã chèn,Inserido,Вставлено|已复制,已複製,Copied,コピー済,복사됨,Copiado,Copié,Kopiert,Kopyalandı,Đã sao chép,Copiado,Скопировано|填入 ~,,Insert ~,~ を入力,~ 입력,Insertar ~,Insérer ~,~ einfügen,~ ekle,Chèn ~,Inserir ~,Вставить ~|额度偏低,額度偏低,Low Quota,残枠少,할당 부족,Cuota baja,Quota bas,Knapp,Düşük Kota,Quota thấp,Cota baixa,Мало квоты|余量偏紧,餘量偏緊,Running Low,残り少なめ,잔여 적음,Casi agotada,Presque épuisé,Wird knapp,Azalıyor,Sắp cạn,Quase esgotada,На исходе|充裕,,Healthy,余裕あり,여유,Óptima,Optimal,Reichlich,Yeterli,Dồi dào,Saudável,Достаточно|待命,,Idle,待機中,대기 중,Inactivo,Inactif,Bereit,Boşta,Chờ,Ocioso,Ожидание|周额度,週額度,Weekly,週間枠,주간,Semanal,Hebdo,Woche,Haftalık,Tuần,Semanal,Неделя|5h窗口,5h視窗,5h Win,5h枠,5h 창,5h,,,5s,Khung 5h,5h,Окно 5ч|主会话,主會話,Main,メイン,메인,Principal,,Haupt,Ana,Chính,Principal,Основной|^子代理,,^Sub,^サブ,^서브,^Sub,^Sous,^Sub,^Alt,^Phụ,^Sub,^Подагент'.replace(/~/g,CP).replace(/\^/g,'Swarm/')).map(r=>{let p='';return r.split(',').map(c=>(p=c||p))}),LP0=Z('偏快,,Fast,速め,빠름,Rápido,Rapide,Schnell,Hızlı,Nhanh,Rápido,Быстро|正常,,On pace,適正,적정,Normal,,Im Takt,Dengeli,Ổn định,No ritmo,В темпе|偏慢,,Slow,緩やか,여유,Lento,Lent,Langsam,Yavaş,Chậm,Lento,Медленно|应余,應餘,Exp,目安,예상,Esp.,Att.,Soll,Bekl.,Dự kiến,Esp.,Ожид.').map(r=>{let p='';return r.split(',').map(c=>(p=c||p))}),QP_CSS='#context-card .pv-qrows{display:grid!important;grid-template-columns:auto minmax(0,1fr) auto!important;column-gap:8px!important;row-gap:6.5px!important;align-items:center!important}#context-card .pv-qrow{grid-column:1/-1!important;display:grid!important;grid-template-columns:subgrid!important;align-items:center!important}#context-card .pv-qval{justify-self:end!important;text-align:right!important;min-width:0!important}#context-card .pv-qrow .pv-qbar{overflow:visible!important}.pv-qmark{position:absolute;top:-2px;bottom:-2px;width:1.5px;margin-left:-.75px;border-radius:9px;background:#fffd;box-shadow:0 0 4px #0007;pointer-events:none;z-index:2}:host([data-pv-light="1"]) .pv-qmark{background:#0f172ac7;box-shadow:0 0 3px #fffc}',
  M = Math,
  x0 = M.max,
  n0 = M.min,
  r0 = M.round,
  a0 = M.abs,
  fn = Number.isFinite,
  f0 = (n, k = 1) => n.toFixed(k),
  F = Date.now,
  cp = (v, a, b) => x0(a, n0(b, v)),
  cM = (m) => (/claude|anthropic/i.test(m || '') ? C5 : GM),
  cR = (u, x, p, rt = G.__agPrismTelemetryState || RT0) => rt?.computeLayerRatios?.(u, x, p) || [0, 0, 0],
  qI = (g, fb, n = g?.name || g?.id, k = K0?.qKind?.(g)) =>
    k === C5 ? [C5, 'Claude', 'Claude / GPT']
      : k === GM ? [GM, 'Gemini', 'Gemini']
      : ['other', (n || fb[0]).slice(0, 10), n || fb[1]],
  qW = (g) =>
    ['5h', WW]
      .map((k, i) => {
        const o = g?.windows?.[k] || g?.[i ? k : 'fiveHour'];
        return o && [k, K0?.qWin?.(o), o];
      })
      .filter((a) => a?.[1]),
  qPc=(r,m0,w,sp=w===WW?6048e5:18e6)=>{if(!(m0>0)||m0>=sp)return N;let ex=m0/sp;if(r>=.995&&ex>=.98)return N;let dl=r-ex,th=w===WW?.1:.05,tr=(r<=.01&&ex>.02)||dl<=-th?'fast':dl>=th?'slow':'on_track';return{ex,tr,sv:tr==='fast'?+(r<=.15||dl<=-.2)+1:0}},ML=MK+'Last';

  function renderQuotaSection(a) {
    const [W, sk, st, qS, qT, qP, qB, qR, tk, qK, setK, gs, tu, sN, fb, T, TP, mBtn, mEl, mDiv, mSp, ev, u] = a, [clr, ap, sA0, tx, stp, fK] = u;
    qS[HD] = false;
    const ag = (qK && gs.find((x) => x.id === qK || x.name === qK)) || sk?.resolveQuotaGroup?.(gs, st.m, W) || N;
    clr(qB);
    clr(qR);
    if (ag) {
      qT[HD] = qP[HD] = false;
      tx(qT, qI(ag, fb)[2]);
      const nw = F();
      const pK = Z('low|tight|ok|idle');
      const fs = qW(ag).map(([w, x, o]) => {
        const m0 = (sk?.qRt?.(x.t) ?? NaN) - nw;
        const bi = pK.indexOf(o?.pace);
        const sev = bi < 0 ? (x.r <= 0.15 ? 0 : x.r <= 0.35 ? 1 : 2) : bi;
        return [w, x.r, fn(m0) ? x0(0, m0) : -1, sev, o];
      });
      const i = fs.length ? n0(...fs.map((a) => a[3])) : 3;
      sA0(qP, { [D + 'pace']: pK[i] });
      tx(qP, T(11 + i));
      if (!(qB[HD] = gs.length <= 1)) {
        for (const g of gs) {
          const d = g.id || g.name || '';
          const u = mBtn({ c: j + 'qtab', [P + 'qgroup']: d, [A2]: g === ag, _: qI(g, fb)[1] });
          ev(u, CL, (e) => { stp(e); setK(d); });
          ap(qB, u);
        }
      }
      for (const [w, r, m0, wi, o] of fs) {
        const p = cp(r * 100, 0, 100);
        const q = mEl('i', { c: j + 'qs', [P + 'quota-fill']: w });
        const bt = o?.paceTrend;
        const pc = fn(o?.expPct) ? { ex: cp(o.expPct / 100, 0, 1), tr: bt || 'on_track' } : bt === 'idle' ? N : qPc(r, m0, w);
        const bk0 = [q];
        let tip = '';
        const em = o?.etaMs;
        const eT = fn(em) && em >= 0 && m0 > 0 && em<m0*.95?' ~'+(em>0&&sk?.qEta?.(nw+em)||'0m'):'';
        q[ST].width = f0(p) + '%';
        if (pc) {
          const exP = r0(pc.ex * 100), df = a0(r0(p) - exP), isF = pc.tr === 'fast', isS = pc.tr === 'slow';
          const mk = mEl('i', { c:j+'qmark',[D+'pace-trend']:pc.tr, [P + 'quota-expected']: exP, [A1 + HD]: T1 });
          mk[ST].left=f0(pc.ex*100)+'%';
          bk0.push(mk);
          tip = `${TP(3)} ${exP}% · ${TP(isF ? 0 : isS ? 2 : 1)}${df && (isF || isS) ? ` (${isF ? '-' : '+'}${df}%)` : ''}${eT ? ' ·' + eT : ''}`;
        }
        const etaStr = m0 >= 0 ? ' · ' + ((m0 > 0 && fn(m0) && sk?.qEta?.(nw + m0)) || T(7)) : '';
        ap(qR, mDiv('qrow', [mSp('qlbl', T(w === WW ? 15 : 16)), mDiv('qbar', bk0), mSp('qval', r0(p) + '%' + etaStr)], { [D + 'window']: w, [DW]: wi < 2 ? 2 - wi : 0, ...(pc ? { [D + 'pace-trend']: pc.tr, title: tip } : eT ? { title: eT.trim() } : {}) }));
      }
    } else qT[HD] = qP[HD] = qB[HD] = true;
    if (!(tk[HD] = sN <= 0)) {
      const k = (x) => x?.totalTokens ?? 0, own = k(tu?.own), del = tu.delegated ? k(tu.delegated) : x0(0, k(tu.total) - own);
      tx(tk, own + del > 0 ? `${T(17)} ${fK(own)} · ${T(18)}(${sN}) ${fK(del)}` : `${T(18)} · ${sN}`);
    }
  }

  // Minimal fallback for standalone VM sandbox tests loaded without pulse-vial-runtime.js
  function mountStandaloneFallback(opts = {}) {
    const W = opts.win || G;
    const Q = opts.doc || W.document;
    if (!opts.allowMultiple) { try { W[BK]?.destroy?.(); } catch {} }
    let host = null;
    let styleEl = null;
    let railEl = null;
    let btnEl = null;
    let cbEl = null;
    let bwEl = null;
    const findHost = () => {
      if (!Q) return null;
      const list = [...(Q.querySelectorAll?.('#ag-prism-pulse-bar,[data-ag-prism-pulse-bar],[data-ag-prism-fallback="1"]') || [])];
      return list.find((el) => el?.shadowRoot && el.isConnected !== false) || null;
    };
    const clearNodes = (sr) => {
      if (!sr) return;
      [...(sr.querySelectorAll?.(`${S1},[${IA}="1"],.pv-btn,.pv-acts,.pv-rail,.pv-cb,.pv-bw,.pv-qt`) || [])].forEach((n) => n.remove?.());
    };
    const attach = () => {
      host = findHost();
      const sr = host?.shadowRoot;
      if (!host || !sr) return false;
      clearNodes(sr);
      if (Q.createElement) {
        styleEl = Q.createElement('style');
        styleEl.setAttribute(SA, '1');
        styleEl.textContent = CSS + QP_CSS;
        sr.appendChild(styleEl);
        const cd = sr.getElementById?.('context-card') || sr.querySelector?.('#context-card');
        if (cd) {
          railEl = Q.createElement('aside');
          railEl.setAttribute('class', 'pv-rail');
          railEl.setAttribute(IA, '1');
          cd.insertBefore ? cd.insertBefore(railEl, cd.firstChild) : cd.appendChild(railEl);
          const hd = cd.querySelector?.('.heading');
          if (hd) {
            btnEl = Q.createElement('button');
            btnEl.setAttribute('class', 'pv-btn');
            btnEl.setAttribute(IA, '1');
            hd.appendChild(btnEl);
          }
          bwEl = Q.createElement('div');
          bwEl.setAttribute('class', 'pv-bw');
          bwEl.setAttribute(IA, '1');
          cd.appendChild(bwEl);
        }
        const cc = sr.querySelector?.('[data-card="context"]');
        if (cc) {
          cbEl = Q.createElement('span');
          cbEl.setAttribute('class', 'pv-cb');
          cbEl.setAttribute(IA, '1');
          cc.appendChild(cbEl);
        }
      }
      return true;
    };
    const dbg = () => ({ attached: !!(host && host.shadowRoot && host.isConnected !== false), mode: 'vial' });
    const inst = {
      sync: async () => { attach(); return dbg(); },
      setVialEnabled: () => {},
      setActiveHost: () => host,
      getActiveHost: () => host,
      getDebugState: dbg,
      destroy: () => {
        try { clearNodes(host?.shadowRoot); } catch {}
        styleEl = railEl = btnEl = cbEl = bwEl = null;
        host = null;
        if (W[BK] === inst) delete W[BK];
      },
    };
    if (!opts.allowMultiple) W[BK] = inst;
    return inst;
  }

  const BUNDLE = { K0, CSS, U0, QP_CSS, L0, LP0, qI, qW, qPc, renderQuotaSection };
  const M1 = (opts = {}) => {
    const rt = (opts.win || G)?.__agCsPulseVialRuntime || G.__agCsPulseVialRuntime || RT0;
    if (rt?.createBridge) return rt.createBridge(opts, BUNDLE);
    return mountStandaloneFallback(opts);
  };

  return {
    STORAGE_KEY: SK,
    HOST_ID: 'ag-prism-pulse-bar',
    computeLayerRatios: cR,
    detectCamp: cM,
    mountPulseVialBridge: M1,
  };
});
