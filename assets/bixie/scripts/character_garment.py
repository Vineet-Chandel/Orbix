"""Reference-driven varsity garment and lower-body construction."""

from math import cos, pi, sin

from mathutils import Vector

from character_mesh import TAU, ease, grid, interpolate, lathe, piping, shell, signed_power, sweep


# z, half width, depth, depth center, center-front opening angle
JACKET = [
    (1.18, .582, .368, .065, .360),
    (1.21, .603, .381, .059, .350),
    (1.29, .615, .398, .061, .340),
    (1.41, .603, .412, .060, .300),
    (1.57, .614, .419, .051, .275),
    (1.74, .635, .404, .054, .245),
    (1.89, .651, .364, .063, .217),
    (2.01, .612, .326, .071, .220),
    (2.10, .468, .281, .074, .246),
    (2.16, .319, .239, .058, .306),
    (2.19, .284, .209, .051, .378),
]
JACKET_STATIONS = list(interpolate(JACKET, 6))


def section_at(z):
    for a, b in zip(JACKET_STATIONS, JACKET_STATIONS[1:]):
        if z <= b[0]:
            t = max(0, (z - a[0]) / (b[0] - a[0]))
            return (z, *(x + (y - x) * t for x, y in zip(a[1:], b[1:])))
    return JACKET_STATIONS[-1]


def jacket_point(station, angle, offset=0):
    z, width, depth, center, _ = station
    # Shallow silhouette folds gather near the hem and the arm seam.
    fold = .014 * sin(9 * angle + 8 * z) * (1 - ease(1.25, 1.57, z)) * sin(angle) ** 2
    fold += .010 * cos(13 * z - 3 * abs(angle)) * ease(1.55, 1.86, z) * (1 - ease(1.9, 2.11, z))
    return ((width + offset + fold) * signed_power(sin(angle), .94),
            center - (depth + offset + fold) * signed_power(cos(angle), .83), z)


def angle_from_x(z, x):
    low, high = 0., pi / 2
    for _ in range(20):
        mid = (low + high) / 2
        if jacket_point(section_at(z), mid)[0] < abs(x):
            low = mid
        else:
            high = mid
    return (low + high) / 2 * (-1 if x < 0 else 1)


def front(z, x, offset=.008):
    return jacket_point(section_at(z), angle_from_x(z, x), offset)


def torso(group, m):
    rows = []
    for station in JACKET_STATIONS:
        gap = station[-1]
        rows.append([jacket_point(station, gap + (TAU - gap * 2) * i / 80) for i in range(81)])
    jacket = grid(group, "Jacket | curved open varsity shell", rows, [m["varsity"]], wrap=False)
    shell(jacket, .047, .017)
    jacket["construction"] = "Continuous back and two shaped front panels with an open center"
    # A cream body and ring-shaped neckline sit inside the jacket opening.
    sweep(group, "Shirt | cotton body", [
        (0, .063, 1.17, .33, .462), (0, .051, 1.24, .344, .488), (0, .03, 1.61, .360, .480),
        (0, .035, 1.91, .324, .466), (0, .042, 2.06, .263, .355), (0, .039, 2.152, .197, .257),
        (0, .045, 2.167, .186, .232),
    ], [m["cotton"]], sides=48, exponent=.85)
    neckline = [(0.238 * sin(TAU*i/54), .04 - .192 * cos(TAU*i/54),
                 2.155 - .013 * cos(TAU*i/54)) for i in range(55)]
    piping(group, "Shirt | crew neck binding", neckline, .024, m["shirt_edge"], samples=1,
           orient=(0, 0, 1))
    sweep(group, "Neck", [(0,.038,2.08,.165,.195),(0,.030,2.238,.171,.204),
                          (0,.015,2.38,.180,.200)], [m["skin"]], sides=36)
    for side, label in ((-1, "L"), (1, "R")):
        piping(group, f"Jacket | front binding {label}",
               [jacket_point(section_at(z), side * section_at(z)[-1], .008)
                for z in (1.197, 1.26, 1.4, 1.62, 1.82, 1.98, 2.09, 2.17)],
               .023, m["rib"])
        piping(group, f"Jacket | pocket recess {label}",
               [front(z, side*x, .010) for x, z in ((.456,1.43),(.401,1.48),(.330,1.53),(.290,1.565))],
               .031, m["seam"])
        piping(group, f"Jacket | ivory pocket welt {label}",
               [front(z, side*x, .040) for x, z in ((.452,1.438),(.397,1.488),(.328,1.537),(.299,1.558))],
               .020, m["cream_trim"])
        for i, z in enumerate((1.377, 1.625, 1.88, 2.023)):
            a = side * (section_at(z)[-1] + .112)
            x,y,_ = jacket_point(section_at(z), a, .010)
            lathe(group, f"Jacket | snap {label}.{i+1}", (x,y,z), (.46*sin(a),-cos(a),.035),
                  [(-.012,.030,0),(0,.042,1),(.012,.044,1),(.025,.038,1),(.028,.027,1)],
                  [m["seam"], m["snap"]], sides=20)
    hem_rows = []
    for height, offset, _ in ((1.165,-.012,0),(1.176,.012,0),(1.190,.024,0),(1.205,.025,1),(1.229,.025,0),
                              (1.244,.025,1),(1.257,.023,0),(1.279,.017,0),(1.29,0,0)):
        _, w,d,c,g = section_at(max(1.18,height))
        station = (height,w,d,c,g)
        hem_rows.append([jacket_point(station, g+(TAU-2*g)*i/72, offset) for i in range(73)])
    stripes = {3,5}
    band = grid(group, "Jacket | striped rib-knit waistband", hem_rows, [m["rib"],m["cream_trim"]],
                wrap=False, stripe=lambda row, _: int(row in stripes))
    shell(band, .034, .009)

    # Continuous band around the curved collar. Front ends descend into the opening.
    collar_rows = []
    for dz, extra in ((-.037,.001),(-.034,.024),(-.014,.037),(.007,.041),(.031,.039),
                      (.056,.034),(.072,.025),(.079,.010),(.069,-.006)):
        row = []
        for i in range(65):
            a = .55 + (TAU-1.10)*i/64
            rear = (1 - cos(a)) / 2
            base = 2.094 + .130 * rear + .027 * sin(a) ** 2
            row.append(((.280+extra)*sin(a), .052-(.238+extra)*cos(a), base+dz))
        collar_rows.append(row)
    collar = grid(group,"Jacket | wrapped varsity collar",collar_rows,[m["rib"],m["cream_trim"]],
                  wrap=False,stripe=lambda row, _: int(row in {3,5}))
    shell(collar,.029,.011)


def sleeves(group, m, relaxed):
    for side, label in ((-1, "L"), (1, "R")):
        forward = (.055 if side < 0 else -.047) if relaxed else 0
        elbow = .843 if relaxed else .885
        cuff = .930 if relaxed else 1.115
        cuff_z = 1.416 if relaxed else 1.545
        start = (side*.475,.073,2.013)
        stop = (side*cuff,.014+forward,cuff_z)
        sleeve = sweep(group, f"Jacket | bent sleeve {label}", [
            (*start,.121,.129), (side*.570,.054,1.982,.187,.198),
            (side*.666,.040,1.903,.219,.218), (side*.757,.036+forward*.32,1.769,.214,.205),
            (side*elbow,.029+forward*.58,1.630,.197,.187,.04*side),
            (side*(cuff-.026),.022+forward*.87,cuff_z+.069,.173,.166,.07*side),
            (*stop,.154,.152,.08*side),
        ], [m["cotton"]], sides=36, samples=4)
        sleeve["deformation"] = "Continuous shoulder to wrist rings"
        wrist = Vector(stop)
        tangent = Vector((side*(.42 if relaxed else .67),-.074,-.904 if relaxed else -.738)).normalized()
        cuff_rows = []
        for distance, r in ((-.057,.149),(-.033,.167),(-.014,.172),
                            (.003,.171),(.025,.170),(.039,.169),
                            (.057,.164),(.076,.153),(.080,.141)):
            cuff_rows.append((*(wrist+tangent*distance),r*1.015,r))
        sweep(group,f"Jacket | striped cuff {label}",cuff_rows,[m["rib"],m["cream_trim"]],
              sides=34,samples=1,stripe=lambda row,_:int(row in {3,5}))
        sweep(group, f"Glove | palm {label}", [
            (*(wrist+tangent*.055),.131,.130), (*(wrist+tangent*.126),.156,.153),
            (*(wrist+tangent*.208),.155,.147), (*(wrist+tangent*.278),.104,.099),
            (*(wrist+tangent*.312),.017,.017),
        ], [m["glove"]], sides=30, exponent=.91)
        thumb_root = wrist + tangent*.152 + Vector((-side*.076,-.059,0))
        sweep(group,f"Glove | thumb {label}",[
            (*thumb_root,.066,.074),(*(thumb_root+Vector((-.044*side,-.049,-.053))),.069,.074),
            (*(thumb_root+Vector((-.052*side,-.070,-.095))),.026,.034)
        ],[m["glove"]],sides=20)


def lower_body(group, m):
    sweep(group,"Shorts | seat and waist",[(0,.082,.857,.337,.468),(0,.080,.954,.369,.535),
          (0,.071,1.094,.385,.546),(0,.067,1.225,.347,.515)],[m["shorts"]],sides=48,exponent=.82)
    for side,label in ((-1,"L"),(1,"R")):
        x=side*.301
        sweep(group,f"Shorts | trouser leg {label}",[
            (x,.076,.736,.259,.239),(x,.077,.755,.277,.251),
            (x,.080,.832,.293,.261),(x*.956,.082,1.034,.323,.270),
            (x*.839,.084,1.161,.308,.261),
        ],[m["shorts"]],sides=34,samples=4,exponent=.75)
        piping(group,f"Shorts | pressed side seam {label}",[(side*.541,.046,.761),(side*.555,.047,.831),
               (side*.557,.048,.913),(side*.517,.057,1.06)],.012,m["shorts_seam"])
        piping(group,f"Shorts | white side stitch {label}",[(side*.536,-.031,.761),(side*.548,-.028,.831),
               (side*.550,-.033,.913),(side*.511,-.041,1.05)],.013,m["cream_trim"])
        sweep(group,f"Leg {label}",[(x,.062,.462,.130,.141),(x,.070,.611,.143,.150),
              (x*.990,.074,.784,.157,.170)],[m["skin"]],sides=32)
        sweep(group,f"Sock | cream knit {label}",[(x,.062,.344,.163,.169),(x,.066,.464,.163,.167),
              (x,.070,.502,.172,.174),(x,.070,.547,.171,.178),(x,.069,.553,.161,.165)],
              [m["sock"]],sides=32)
        shoe(group,m,x,label)
    sweep(group,"Tail | rounded fleece",[(0,.314,1.041,.100,.109),(.015,.392,1.050,.172,.156),
          (.017,.493,1.062,.170,.171),(.005,.571,1.083,.119,.132),(-.005,.622,1.094,.027,.029)],
          [m["wool"]],sides=36,samples=4,orient=(1,0,0))


def shoe(group,m,x,label):
    sides=52
    # A wide toe and narrowed heel, built from different footprint sections.
    def footprint(row, a):
        z, radius, reach, cy, skew = row
        toe = (1 + cos(a))/2
        return (x + radius*signed_power(sin(a),.77)*( .80 + .20*toe) + skew*toe,
                cy-reach*signed_power(cos(a),.82),z)
    outsole=[(.013,.235,.418,-.110,0),(.024,.260,.430,-.110,0),(.051,.277,.451,-.110,.004),
             (.089,.276,.450,-.110,.005),(.101,.267,.439,-.110,.005),
             (.150,.266,.437,-.110,.005),(.168,.254,.426,-.11,.005)]
    grid(group,f"Sneaker | sole and foxing {label}",
         [[footprint(r,TAU*i/sides) for i in range(sides)] for r in outsole],
         [m["shoe_red"],m["rubber"],m["shoe_seam"]],caps=True,
         stripe=lambda row,_:0 if row<2 else (2 if row==3 else 1))
    upper=[(.152,.251,.417,-.104,.005),(.174,.257,.415,-.104,.006),
           (.221,.249,.397,-.102,.007),(.265,.232,.344,-.056,.006),
           (.314,.215,.285,.003,.005),(.377,.191,.206,.044,0),
           (.463,.174,.180,.058,0),(.489,.161,.169,.063,0)]
    rows = list(interpolate(upper,4))
    grid(group,f"Sneaker | sculpted upper and toe cap {label}",
         [[footprint(r,TAU*i/sides) for i in range(sides)] for r in rows],
         [m["shoe_red"],m["rubber"]],caps=True,
         stripe=lambda row,col:int(rows[row][0]<.269 and (col<9 or col>=sides-9)))
    collar=[(.454,.172,.178,.061,0),(.471,.180,.185,.061,0),
            (.489,.175,.181,.062,0),(.501,.164,.171,.062,0)]
    grid(group,f"Sneaker | padded heel collar {label}",
         [[footprint(r,TAU*i/sides) for i in range(sides)] for r in collar],
         [m["shoe_red"]],caps=False)
    for i,(y,z,w) in enumerate(((-.322,.286,.115),(-.260,.328,.115),(-.198,.372,.108),(-.140,.415,.105))):
        piping(group,f"Sneaker | lace {label}.{i+1}",[(x-w,y+.015,z-.020),
               (x-w*.4,y-.008,z+.007),(x+w*.43,y-.006,z+.008),(x+w,y+.019,z-.015)],
               .017,m["lace"],samples=3)
    for s in (-1,1):
        piping(group,f"Sneaker | quarter seam {label}.{s}",[(x+s*.206,-.367,.234),(x+s*.220,-.285,.238),
               (x+s*.217,-.178,.256),(x+s*.202,-.083,.287),(x+s*.173,.030,.374),
               (x+s*.163,.091,.441)],.010,m["shoe_seam"])
