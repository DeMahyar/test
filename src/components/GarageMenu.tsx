import { useEffect, useRef, useState } from "react";
import {
  Settings,
  Volume2,
  Download,
  VolumeX,
  ChevronRight,
  ChevronLeft,
  ChevronsLeft,
  MapPin,
  Trophy,
  Wrench,
  Bike,
  Gift,
  LockKeyhole,
  Check,
  Star,
  Maximize,
  Minimize,
  Gauge,
  ArrowUpCircle,
  Flag,
  SlidersHorizontal,
} from "lucide-react";
import {
  STAGE_LIST,
  STAGES,
  UPGRADE_LIST,
  getUpgradeCost,
  type SaveGameData,
  type UpgradeKey,
  type PlayableStageId,
} from "../physics/stages";
import {
  SHOWCASE_BIKES,
  SHOWCASE_BIKE_ORDER as ids,
  computeBikePerformanceBars,
  type PlayableBikeId,
  type ShowcaseBikeId,
} from "../physics/bikes";
import { formatPersianNumber as fa } from "../utils/persian";
import { getSharedAudioManager } from "../audio/audioManager";
import { prepareRaceArt } from "./motoRenderer";
import "./garage.css";
export type GarageViewTab = "garage" | "stage";
interface Props {
  saveData: SaveGameData;
  initialTab?: GarageViewTab;
  onSelectStage: (id: PlayableStageId) => void;
  onUnlockStage: (id: PlayableStageId) => boolean;
  onSelectBike: (id: PlayableBikeId) => void;
  onBuyBike: (id: PlayableBikeId) => boolean;
  onBuyUpgrade: (id: PlayableBikeId, key: UpgradeKey) => void;
  onStartRun: (race:boolean) => void;
  onRedeem: () => void;
  onToggleSound: () => void;
}
const pictures = ["/cross.webp", "/beast.webp", "/sport.webp"];
const titles = {
  mode: "انتخاب حالت بازی",
  stage: "انتخاب جاده",
  bikes: "موتورهای من",
  up: "ارتقای موتور",
  scores: "رکوردها",
  settings: "تنظیمات",
};
const name = (id: ShowcaseBikeId) => SHOWCASE_BIKES[id].name.split(" (")[0];
const roads = STAGE_LIST.filter((s) => s.id !== "moon");
function Coin() {
  return (
    <i className="gold">
      <Star fill="currentColor" />
    </i>
  );
}
export function GarageMenu(p: Props) {
  const d = p.saveData;
  const [code, setCode] = useState("");
  const [panel, open] = useState<keyof typeof titles | null>(
    p.initialTab === "stage" ? "stage" : null,
  );
  const [index, setIndex] = useState(ids.indexOf(d.selectedBikeId));
  const [message, notify] = useState("");
  const [quality, setQuality] = useState(
    () => localStorage.getItem("jm-quality") || "hd",
  );
  const [still, setStill] = useState(
    () => localStorage.getItem("jm-still") === "true",
  );
  const [full, setFull] = useState(!!document.fullscreenElement);
  const start = useRef(0);
  const id = ids[index],
    bike = SHOWCASE_BIKES[id],
    owned = d.ownedBikes[id];
  const stage = STAGES[d.selectedStage];
  function view(i: number) {
    const next = (i + ids.length) % ids.length;
    setIndex(next);
    const b = ids[next];
    if (d.ownedBikes[b]) p.onSelectBike(b);
  }
  function play() {
    if (owned) { prepareRaceArt(); open("mode"); }
    else if (d.coins < bike.price) notify("برای خرید این موتور سکه کافی نداری");
    else p.onBuyBike(id);
  }
  useEffect(() => {
    if (message) {
      const t = setTimeout(() => notify(""), 2100);
      return () => clearTimeout(t);
    }
  }, [message]);
  useEffect(() => {
    const update = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (e.key === "Escape") open(null);
      if (panel || e.repeat) return;
      if (e.key === "ArrowLeft") view(index - 1);
      if (e.key === "ArrowRight") view(index + 1);
      if (
        (e.key === "Enter" || e.key === " ") &&
        !(e.target instanceof HTMLButtonElement)
      ) {
        e.preventDefault();
        play();
      }
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  });
  return (
    <main
      className={"pit" + (still ? " still" : "")}
      dir="rtl"
      onClickCapture={(e) => {
        if ((e.target as Element).closest("button"))
          getSharedAudioManager().playUiClick();
      }}
    >
      {!panel && (
        <>
          <div className="horizon" />
          <div className="sparks">
            {Array.from({ length: 20 }, (_, i) => (
              <i
                key={i}
                style={{
                  left: `${i * 5}%`,
                  bottom: `${(i * 17) % 43}%`,
                  animationDelay: `-${i * 0.73}s`,
                }}
              />
            ))}
          </div>
          <h1 className="mark">
            <span>جمشید</span> <b>موتوری</b>
          </h1>
          <div className="tools" dir="ltr">
            <button aria-label="تنظیمات" onClick={() => open("settings")}>
              <Settings />
            </button>
            <button
              aria-label="صدای بازی"
              aria-pressed={!d.soundMuted}
              onClick={p.onToggleSound}
            >
              {d.soundMuted ? <VolumeX /> : <Volume2 />}
            </button>
            <div className="cash">
              <Coin />
              {fa(d.coins)}
            </div>
          </div>
          <nav>
            {(
              [
                ["bikes", Bike, "موتورها"],
                ["up", Wrench, "ارتقا"],
                ["scores", Trophy, "رکوردها"],
              ] as const
            ).map(([key, Icon, label]) => (
              <button key={key} onClick={() => open(key)}>
                <Icon />
                {label}
              </button>
            ))}
          </nav>
          <div
            className="showroom"
            onPointerDown={(e) => {
              start.current = e.clientX;
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerUp={(e) => {
              let dx = e.clientX - start.current;
              if (Math.abs(dx) > 38) view(index - Math.sign(dx));
            }}
          >
            <div className="shadowBike" />
            <img
              key={id}
              draggable={false}
              src={pictures[index]}
              alt={name(id)}
            />
          </div>
          <div className="bikeSelect" dir="ltr">
            <button aria-label="موتور قبلی" onClick={() => view(index - 1)}>
              <ChevronLeft />
            </button>
            <div>
              <strong dir="rtl">
                {!owned && <LockKeyhole />}
                {name(id)}
              </strong>
              <div className="dots">
                {ids.map((v, i) => (
                  <button
                    aria-label={name(v)}
                    key={v}
                    className={i === index ? "chosen" : ""}
                    onClick={() => view(i)}
                  />
                ))}
              </div>
            </div>
            <button aria-label="موتور بعدی" onClick={() => view(index + 1)}>
              <ChevronRight />
            </button>
          </div>
          <button className="track" onClick={() => open("stage")}>
            <img src={stage.previewImageUrl} alt="" />
            <span>
              <small>
                <MapPin />
                انتخاب جاده
              </small>
              {stage.name}
            </span>
            <ChevronLeft />
          </button>
          <button className="go" onClick={play}>
            <span>
              {owned
                ? "شروع بازی"
                : bike.playable
                  ? `خرید • ${fa(bike.price)}`
                  : "به‌زودی"}
            </span>
            {owned ? <ChevronsLeft /> : <LockKeyhole />}
          </button>
        </>
      )}
      {panel && (
        <div className={`page ${panel}`}>
          <section
            aria-label={titles[panel]}
            key={panel}
            onClick={(e) => e.stopPropagation()}
          >
            <header>
              <button autoFocus aria-label="بازگشت" onClick={() => open(null)}>
                <ChevronRight />
              </button>
              <h2>{titles[panel]}</h2>
              <span>
                <Coin />
                {fa(d.coins)}
              </span>
            </header>
            <div className="sheet">
              {panel === 'mode' && <>
                <button className="row" onClick={()=>p.onStartRun(false)}><Bike size={38}/><span>معمولی<small>تک‌نفره و بدون خط پایان • رکوردت رو بشکن</small></span><ChevronLeft/></button>
                <button className="row" onClick={()=>p.onStartRun(true)}><Flag size={38}/><span>مسابقه‌ای<small>۳ رقیب • ۲۴۰ متر تا خط پایان</small></span><ChevronLeft/></button>
              </>}
              {panel === "up" && (
                <div className="tunePhoto">
                  <img src={pictures[index]} alt={name(id)} />
                </div>
              )}
              {panel === "scores" && (
                <h3>
                  <Trophy />
                  بهترین مسافت هر مسیر
                </h3>
              )}
              {(panel === "stage" || panel === "scores") &&
                roads.map((s) => {
                  const k = s.id as PlayableStageId;
                  return (
                    <button
                      key={k}
                      className={
                        "row road " + (k === d.selectedStage ? "picked" : "")
                      }
                      onClick={() => {
                        if (!d.ownedStages[k]) {
                          if (panel === "scores") {
                            open("stage");
                            return;
                          }
                          if (d.coins < s.unlockPrice)
                            return notify("برای باز کردن مسیر سکه کافی نداری");
                          p.onUnlockStage(k);
                        } else p.onSelectStage(k);
                        open(null);
                      }}
                    >
                      <img src={s.previewImageUrl} />
                      <span>
                        {s.name}
                        <small>
                          {s.difficultyLabel} · {s.surfaceBadge}
                        </small>
                      </span>
                      {panel === "scores" ? (
                        <b>
                          <Flag />
                          {fa(Math.floor(d.bestDistance[k]))} متر
                        </b>
                      ) : d.ownedStages[k] ? (
                        k === d.selectedStage ? (
                          <Check />
                        ) : (
                          <ChevronLeft />
                        )
                      ) : (
                        <b>
                          <LockKeyhole />
                          {fa(s.unlockPrice)}
                          <Coin />
                        </b>
                      )}
                    </button>
                  );
                })}
              {panel === "bikes" &&
                ids.map((v, i) => (
                  <button
                    className={"row model " + (v === id ? "picked" : "")}
                    key={v}
                    onClick={() => {
                      view(i);
                      open(null);
                    }}
                  >
                    <img src={pictures[i]} />
                    <span>
                      {name(v)}
                      <small>{SHOWCASE_BIKES[v].subtitle}</small>
                    </span>
                    {d.ownedBikes[v] ? (
                      d.selectedBikeId === v ? (
                        <Check />
                      ) : (
                        <ChevronLeft />
                      )
                    ) : (
                      <b>
                        {fa(SHOWCASE_BIKES[v].price)}
                        <Coin />
                      </b>
                    )}
                  </button>
                ))}
              {panel === "up" &&
                (
                  <>
                    <h3>
                      <Gauge />
                      {name(id)}
                    </h3>
                    <div className="meters">
                      {computeBikePerformanceBars(id, d.upgradesByBike[id]).map(
                        (m, i) => (
                          <div key={m.key}>
                            {["سرعت", "گشتاور", "کمک‌فنر", "تعادل"][i]}{" "}
                            <b>{m.valueLabel}</b>
                            <div>
                              <i style={{ width: `${100 * m.ratio}%` }} />
                            </div>
                          </div>
                        ),
                      )}
                    </div>
                    {!owned ? (
                      <button className="row" onClick={() => open(null)}>
                        اول موتور رو از گاراژ بخر
                        <ChevronLeft />
                      </button>
                    ) : (
                      UPGRADE_LIST.map((u) => {
                        let lvl = d.upgradesByBike[id][u.key],
                          cost = getUpgradeCost(lvl);
                        return (
                          <button
                            key={u.key}
                            className="row"
                            disabled={!cost}
                            onClick={() => {
                              if (d.coins < cost)
                                return notify("سکه کافی نداری");
                              p.onBuyUpgrade(id, u.key);
                              notify(`${u.label} به سطح ${fa(lvl + 1)} رسید`);
                            }}
                          >
                            <ArrowUpCircle />
                            <span>
                              {u.label} · سطح {fa(lvl)}
                              <small>{u.shortDesc}</small>
                            </span>
                            <b>
                              {cost ? (
                                <>
                                  {fa(cost)}
                                  <Coin />
                                </>
                              ) : (
                                "کامل"
                              )}
                            </b>
                          </button>
                        );
                      })
                    )}
                  </>
                )}
              {panel === "settings" && (
                <>
                  <button className="row" onClick={p.onToggleSound}>
                    <Volume2 />
                    صدای بازی<b>{d.soundMuted ? "خاموش" : "روشن"}</b>
                  </button>
                  <button
                    className="row"
                    onClick={() => {
                      setStill(!still);
                      localStorage.setItem("jm-still", String(!still));
                    }}
                  >
                    <SlidersHorizontal />
                    کاهش حرکت<b>{still ? "روشن" : "خاموش"}</b>
                  </button>
                  <label className="row">
                    <Gauge />
                    کیفیت گرافیک
                    <select
                      value={quality}
                      onChange={(e) => {
                        setQuality(e.target.value);
                        localStorage.setItem("jm-quality", e.target.value);
                      }}
                    >
                      <option value="auto">خودکار</option>
                      <option value="fast">روان</option>
                      <option value="hd">بالاترین</option>
                    </select>
                  </label>
                  <a className="row" href="/jamshid-hd.zip" download>
                    <Download /> دانلود تغییرات گیت‌هاب <b>ZIP</b>
                  </a>
                  {document.fullscreenEnabled && (
                    <button
                      className="row"
                      onClick={() => {
                        (full
                          ? document.exitFullscreen()
                          : document.documentElement.requestFullscreen()
                        ).catch(() => notify("تمام‌صفحه در دسترس نیست"));
                      }}
                    >
                      {full ? <Minimize /> : <Maximize />}
                      {full ? "خروج از تمام‌صفحه" : "تمام‌صفحه"}
                    </button>
                  )}
                  <p>
                    برای گاز دادن دکمهٔ راست و برای ترمز دکمهٔ چپ رو نگه دار. در
                    هوا با همین دکمه‌ها تعادلت رو حفظ کن.
                  </p>
                  <p>
                    کیبورد: راست و چپ برای گاز و ترمز، P برای مکث و R برای شروع
                    دوباره.
                  </p>
                  <form
                    className="row redeem"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (d.referralUsed)
                        return notify("جایزه قبلاً دریافت شده");
                      if (code.trim() !== "MiRO")
                        return notify("کد معرف درست نیست");
                      p.onRedeem();
                      setCode("");
                      notify("۱٬۰۰۰٬۰۰۰ سکه به حسابت اضافه شد");
                    }}
                  >
                    <Gift />
                    <label htmlFor="referral">کد معرف</label>
                    {d.referralUsed ? (
                      <b>
                        جایزه دریافت شد <Check />
                      </b>
                    ) : (
                      <>
                        <input
                          id="referral"
                          dir="ltr"
                          value={code}
                          onChange={(e) => setCode(e.target.value)}
                          placeholder="کد را وارد کن"
                          maxLength={32}
                          autoComplete="off"
                        />
                        <button>ثبت کد</button>
                      </>
                    )}
                  </form>
                </>
              )}
            </div>
          </section>
        </div>
      )}
      {message && <output>{message}</output>}
    </main>
  );
}
