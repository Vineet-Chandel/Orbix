"""Neutral Bixie face, asymmetrical fleece, ears, and headphone assembly."""

from math import cos, pi, sin

from character_mesh import TAU, grid, interpolate, lathe, piping, signed_power, sweep

# z, width, depth, depth center, profile exponent. Front faces -Y.
FACE = [
    (2.265,.019,.018,-.069,.98), (2.294,.243,.200,-.052,.93),
    (2.355,.432,.346,-.028,.86), (2.465,.643,.506,-.014,.83),
    (2.605,.744,.562,-.011,.85), (2.802,.785,.580,-.001,.87),
    (3.053,.797,.579,.010,.89), (3.268,.748,.537,.024,.93),
    (3.487,.623,.450,.031,.98), (3.647,.425,.305,.039,1.0),
    (3.735,.019,.017,.048,1.0),
]
FACE_STATIONS = list(interpolate(FACE, 7))


def face_depth(x, z):
    for a,b in zip(FACE_STATIONS,FACE_STATIONS[1:]):
        if a[0] <= z <= b[0]:
            t=(z-a[0])/(b[0]-a[0])
            width,depth,y,exp=(p+(q-p)*t for p,q in zip(a[1:],b[1:]))
            return y - depth * max(0, 1-(min(1,abs(x)/width))**(2/exp))**(exp/2)
    raise ValueError(f"Facial feature is outside front profile: {z}")


def face(group,m):
    rows = []
    for z,width,depth,y,exp in FACE_STATIONS:
        rows.append([(width*signed_power(sin(TAU*i/64),exp),
                      y-depth*signed_power(cos(TAU*i/64),exp),z) for i in range(64)])
    face_mesh = grid(group,"Face | continuous retopology",rows,[m["skin"]],caps=True)
    face_mesh["construction"] = "New quad ring surface remapped from observed V5 and reference proportions"
    for side,label in ((-1,"L"),(1,"R")):
        rows=[]
        for radius, proud in ((.035,.027),(.30,.027),(.62,.024),(.84,.018),
                              (.96,.010),(1.0,.001),(.96,-.006)):
            row=[]
            for i in range(40):
                a=TAU*i/40
                xp = .279*side + radius*(.073*cos(a)-.016*side*sin(a))
                zp = 2.923+radius*.205*sin(a)
                row.append((xp,face_depth(xp,zp)-proud,zp))
            rows.append(row)
        grid(group,f"Eye | black oval {label}",rows,[m["ink"]],caps=True)
    # Smooth patch laid against the face for the small inverted lamb nose.
    outline = [(-.054,.016),(-.033,.031),(.002,.028),(.036,.031),
               (.057,.015),(.038,-.006),(.016,-.026),(-.009,-.024),(-.035,-.008)]
    outline = list(interpolate(outline[-2:]+outline+outline[:2],4))[8:8+len(outline)*4]
    nose_rows=[]
    for factor,proud in ((.025,.029),(.55,.028),(.85,.022),(1.0,.011),(.95,-.005)):
        nose_rows.append([(x*factor,face_depth(x*factor,2.640+z*factor)-proud,2.640+z*factor)
                          for x,z in outline])
    grid(group,"Nose | small lamb triangle",nose_rows,[m["ink"]],caps=True)
    for side,label in ((-1,"L"),(1,"R")):
        samples=[(0,2.624),(.006*side,2.599),(.027*side,2.571),
                 (.057*side,2.567),(.083*side,2.579),(.094*side,2.596)]
        piping(group,f"Mouth | lamb curve {label}",[(x,face_depth(x,z)-.010,z) for x,z in samples],
               .014,m["ink"], sides=12,samples=4)


def fleece(group,m):
    # Rear cap carries low asymmetric lobes and closes the head behind the temples.
    rows=[]
    cap=[(2.666,.160,.124,.320,.010),(2.754,.470,.257,.332,.021),
         (2.905,.628,.378,.310,.039),(3.114,.747,.467,.258,.062),
         (3.333,.787,.559,.203,.044),(3.567,.750,.578,.146,.023),
         (3.830,.671,.471,.137,.024),(4.000,.486,.355,.122,.019),
         (4.094,.231,.246,.113,.015),(4.125,.019,.019,.087,0)]
    for z,rx,ry,center,amplitude in interpolate(cap,6):
        rows.append([((rx+amplitude*cos(5*a+.24))*sin(a),
                      center-(ry+amplitude*cos(5*a+.25))*cos(a),
                      z+amplitude*.48*sin(4*a+.4))
                     for a in [TAU*i/72 for i in range(72)]])
    grid(group,"Wool | sculpted rear cap",rows,[m["wool"]],caps=True)
    # Individual teardrop sections, ordered from secondary side curls to front overlap.
    clumps = [
        ("Left temple", [
            (-.775,-.110,3.350,.025,.039,0),(-.700,-.255,3.437,.171,.145,.13),
            (-.586,-.388,3.546,.214,.191,.22),(-.440,-.415,3.661,.173,.181,.17),
            (-.298,-.321,3.755,.018,.024,.07)]),
        ("Right temple", [
            (.791,-.107,3.348,.021,.033,0),(.718,-.281,3.402,.171,.153,-.24),
            (.645,-.398,3.515,.213,.185,-.18),(.531,-.397,3.604,.189,.162,-.05),
            (.485,-.267,3.748,.014,.024,0)]),
        ("Crown tuft", [
            (.207,-.197,3.735,.147,.155,0),(.258,-.327,3.884,.299,.302,.09),
            (.305,-.351,4.012,.284,.284,.16),(.334,-.285,4.127,.173,.197,.30),
            (.353,-.213,4.183,.071,.094,.38),(.351,-.175,4.198,.013,.025,.39)]),
        ("Swept left fringe", [
            (-.690,-.408,3.401,.020,.038,.10),(-.618,-.488,3.478,.180,.200,.20),
            (-.481,-.547,3.577,.256,.257,.28),(-.282,-.551,3.696,.302,.281,.30),
            (-.103,-.486,3.791,.246,.235,.23),(.065,-.356,3.824,.124,.133,.12),
            (.139,-.306,3.799,.017,.022,0)]),
        ("Right overlapping fringe", [
            (.567,-.424,3.372,.021,.046,-.05),(.462,-.541,3.445,.204,.219,-.12),
            (.277,-.597,3.482,.246,.245,-.19),(.134,-.556,3.557,.245,.253,-.26),
            (.030,-.464,3.668,.191,.208,-.18),(.025,-.341,3.776,.094,.098,-.08),
            (.080,-.294,3.789,.017,.024,0)]),
    ]
    for name,profile in clumps:
        sweep(group,f"Wool | {name}",profile,[m["wool"]],sides=48,samples=5,exponent=.94)


def headphones(group,m):
    for side,label in ((-1,"L"),(1,"R")):
        sweep(group,f"Ear | soft droop {label}",[
            (side*.576,.101,2.737,.120,.106,.07), (side*.721,.052,2.644,.184,.157,.12),
            (side*.858,-.020,2.552,.215,.175,.17),(side*.977,-.044,2.515,.186,.142,.19),
            (side*1.071,-.006,2.507,.112,.101,.15),(side*1.122,.030,2.536,.026,.022,.09),
        ],[m["ear"]],sides=40,samples=4,exponent=.91)
        axis=(side*.929,-.363,-.034)
        center=(side*.827,-.018,3.034)
        lathe(group,f"Headphones | cushion {label}",center,axis,[
            (-.069,.270,0),(-.050,.340,0),(-.012,.380,0),(.060,.400,0),
            (.137,.400,0),(.180,.374,0),(.195,.336,0)
        ],[m["pad"]],sides=64,shape=.97)
        lathe(group,f"Headphones | lacquer housing, trim and cap {label}",center,axis,[
            (.150,.330,0),(.165,.363,0),(.196,.372,0),(.234,.366,0),
            (.258,.347,0),(.268,.329,0),(.270,.315,1),(.263,.302,1),
            (.262,.286,1),(.279,.279,0),(.311,.270,0),(.349,.242,0),
            (.376,.193,0),(.389,.121,0),(.394,.048,0),(.396,.010,0)
        ],[m["lacquer"],m["lacquer_edge"]],sides=72)
    for name,outer,zrange,base,material in (
        ("lacquer band",1.036,1.125,3.105,m["lacquer"]),
        ("inner band cushion",.974,1.050,3.111,m["pad"]),
    ):
        rows=[]
        for i in range(97):
            a=.05+(pi-.10)*i/96
            extent=sin(a)
            x=outer*cos(a)*(1+.026*extent)
            z=base+zrange*extent**.90
            normal=(cos(a),0,sin(a))
            radial=.057 if name=="lacquer band" else .037
            rows.append([(x+normal[0]*radial*signed_power(cos(TAU*j/24),.59),
                          .102+(.147 if name=="lacquer band" else .136)
                          *signed_power(sin(TAU*j/24),.59)-.035*abs(cos(a)),
                          z+normal[2]*radial*signed_power(cos(TAU*j/24),.59)) for j in range(24)])
        grid(group,f"Headphones | {name}",rows,[material],caps=True)
