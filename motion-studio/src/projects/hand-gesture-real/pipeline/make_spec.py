import json, subprocess, glob, os
CL='/home/dev/.gemini/outputs/google-flow/refs/hand-gestures/clips'
dur={os.path.basename(p)[:-4]: float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',p])) for p in glob.glob(CL+'/*.mp4')}
tl=json.load(open('/tmp/hg/tts/timeline.json'))
N={s['id']:s['durationFrames'] for s in tl['scenes']}
def F(c,a=0,b=None,sp=1): return {'k':'F','clip':c,'a':a,'b':round((b if b is not None else dur[c]-0.04),3),'sp':sp}
def R(c,a=0,b=None,sp=1): d=F(c,a,b,sp); d['k']='R'; return d
def H(c,at,sec): return {'k':'H','clip':c,'at':min(at,dur[c]-0.05),'sec':sec}
def L(s):
    t=0
    for g in s:
        t+= g['sec'] if g['k']=='H' else (g['b']-g['a'])/g['sp']
    return t
def fill(head,rep,n):
    segs=list(head)
    while L(segs) < n/30+0.5: segs+=rep
    return segs
S={
 'g1_arm': fill([H('c_pinch',0,3.2)], [F('c_arm'),R('c_arm')], N['g1_arm']),
 'g2_move': fill([H('c_move',0,0.5)], [F('c_move',0,3.0),H('c_move',3.0,0.6),R('c_move',0,3.0),H('c_move',0,0.6)], N['g2_move']),
 'g3_click': fill([H('c_pinch',0,0.8),F('c_pinch',0.6,1.8),H('c_pinch',1.8,0.25),R('c_pinch',0.6,1.8),H('c_pinch',0.6,1.4),
                   F('c_pinch',1.0,1.6,3),R('c_pinch',1.0,1.6,3),F('c_pinch',1.0,1.6,3),R('c_pinch',1.0,1.6,3),H('c_pinch',1.0,1.5)],
                  [F('c_pinch',0.6,1.8),H('c_pinch',1.8,0.25),R('c_pinch',0.6,1.8),H('c_pinch',0.6,1.2)], N['g3_click']),
 'g4_drag': fill([H('c_pinch',0,0.6),F('c_pinch',0.6,2.0),F('c_drag'),H('c_drag',4.9,0.6),R('c_move',0,3.0)],
                 [H('c_move',0,1.0)], N['g4_drag']),
 'g5_rclick': fill([H('c_rpinch',0,0.8)], [F('c_rpinch',0.8,1.9),H('c_rpinch',1.9,0.5),R('c_rpinch',0.8,1.9),H('c_rpinch',0.8,1.4)], N['g5_rclick']),
 'g6_scroll': fill([H('c_two',0,0.5),F('c_two',0.8)], [F('c_scroll',0,3.8)], N['g6_scroll']),
 'g7_clutch': fill([H('c_move',0,0.5),F('c_move',0,3.0),F('c_fist_close'),F('c_fist_move'),F('c_move',0,3.0)],
                   [H('c_move',3.0,0.6),R('c_move',0,3.0)], N['g7_clutch']),
 'g8_swipe': fill([H('c_swipe',0,0.3),F('c_swipe',0,3.2),R('c_swipe',3.3,5.1,1.7),H('c_swipe',5.2,0.9),F('c_swipe',5.2,9.5)], [H('c_swipe',9.5,1.0)], N['g8_swipe']),
 'g9_hold': fill([F('c_thumbs'),H('c_thumbs',2.9,1.6),R('c_thumbs',0.8,None,1.5),H('c_peace',0,0.5),F('c_peace'),H('c_peace',2.9,1.8),R('c_peace',0.8,None,1.5)],
                 [H('c_peace',0,0.6)], N['g9_hold']),
 'g10_knob': fill([H('c_lpinch',0,0.4),F('c_lpinch',0.8),F('c_knob'),H('c_knob',3.9,0.5),R('c_knob'),R('c_lpinch',1.2,None,1.5)],
                  [H('c_lpinch',0,0.8)], N['g10_knob']),
}
spec={'scenes':[{'id':k,'frames':N[k],'segs':v} for k,v in S.items()]}
json.dump(spec,open('/tmp/hg/spec.json','w'),indent=1)
for k,v in S.items(): print(k, N[k]/30, round(L(v),2), len(v))
