import {userError} from "../port/userError";
import {PremiumPreview} from "./PremiumPreview";
import {MembershipBadge} from "./MembershipBadge";
import {useYearSwipe} from "./useYearSwipe";
import {GoalDialog} from "./GoalWidgets";
import { YearPrompt, YearControls } from "./YearPrompt";
import React, { useState, useEffect, useRef } from "react";
import { View, Alert } from "react-native";
import { File, Paths } from "expo-file-system";
import { shareAsync } from "expo-sharing";
import {
  Body,
  Button,
  Label,
  Field,
  Choices,
  Card,
  BookRow,
  wrap,
  useApp,
  fill,
} from "./ui";
import { Select, Library } from "./Books";
import { catalogLanguage } from "./ranking";
import { annual } from "./model";
import { Meter, Reports } from "../port/Goals";
import { freeMobileLimits, freeStarterThemes } from "./planRules";
import { media } from "../port/core";
import { audit, genreLabels } from "./rules";
export function LanguageSetup() {
  const { save, busy, logout } = useApp(),
    [language, set] = useState("en");
  return (
    <Body
      actions={
        <>
          <Button
            disabled={busy}
            tone="save"
            onPress={() =>
              save((d) => {
                d.settings.recommendationLanguage = language;
                d.languageSetupPending = false;
              })
            }
          >
            Continue
          </Button>
          <Button disabled={busy} onPress={logout}>
            Sign Out
          </Button>
        </>
      }
    >
      <Card title="Create Your Profile">
        <Select
          title="Book Language"
          all="English"
          value={language === "en" ? "" : language}
          options={[...catalogLanguage]
            .filter(([id]) => id !== "en")
            .map(([id, v]) => ({ id, name: v.name }))}
          set={(v) => set(v || "en")}
        />
        <Label>Book Language only affects Recommended for You.</Label>
      </Card>
    </Body>
  );
}
export function LimitedActions() {
  const { plan, repo, logout, recheck, busy } = useApp();
  const [working, set] = useState(false),
    [label, report] = useState("");
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  async function download() {
    if (working) return;
    set(true);
    let file;
    try {
      const csv = await repo.exportCsv((n) => {
        if (live.current) report("Preparing " + n + " Books…");
      });
      if (!live.current) return;
      repo.guard();
      file = new File(Paths.cache, "thousandth-chapter-" + Date.now() + ".csv");
      file.create();
      file.write(csv);
      await shareAsync(file.uri, {
        mimeType: "text/csv",
        UTI: "public.comma-separated-values-text",
      });
    } catch (e) {
      if (live.current) Alert.alert("Export Failed", userError(e));
    } finally {
      if (file?.exists) file.delete();
      if (live.current) {
        set(false);
        report("");
      }
    }
  }
  const locked = busy || working;
  return (
    <View style={{ ...wrap, padding: 6 }}>
      <Button small disabled={locked} onPress={download}>
        {label || (plan.archive ? "Export Full CSV" : "Export CSV")}
      </Button>
      <Button small disabled={locked} onPress={recheck}>
        Check Plan
      </Button>
      <Button small disabled={locked} onPress={logout}>
        Sign Out
      </Button>
    </View>
  );
}
export function Archive() {
  const { data } = useApp();
  return (
    <View style={fill}>
      <Card title={"Read-Only Library · " + data.books.length + " Books"}>
        <Label>
          Annual Premium has ended. View and export every book. Renew to add,
          edit or delete books.
        </Label>
      </Card>
      <Library />
    </View>
  );
}
export function FreeHome() {
  const { data, open, t, plan } = useApp(),
    year = new Date().getFullYear(),
    a = annual(data, year);
  return (
    <Body>
      <YearPrompt />
      <Card title="My Library">
        <Label>
          {data.books.length} of {(plan?.limits||freeMobileLimits).books} books · Saved on this
          device
        </Label>
        <View style={wrap}>
          {[
            ["Owned", "owned"],
            ["To Be Read", "tbr"],
            ["Wishlist", "wishlist"],
            ["Borrowed", "borrowed"],
          ].map(([label, key]) => (
            <Button
              key={key}
              onPress={() => open("Library", { filters: { mode: key } })}
            >
              {label} · {data.books.filter((b) => b[key]).length}
            </Button>
          ))}
        </View>
      </Card>
      <Card title={year + " Reading Challenge"}>
        {a.goal > 0 ? (
          <Meter t={t} n={a.rows.length} target={a.goal} year={year} />
        ) : (
          <Label>{a.rows.length} completed</Label>
        )}
        <Button onPress={() => open("My Goals")}>My Goals</Button>
      </Card>
      <Card title="Recently Added">
        {[...data.books]
          .sort((a, b) =>
            String(b.added || "").localeCompare(String(a.added || "")),
          )
          .map((b) => (
            <BookRow key={b.id} book={b} />
          ))}
      </Card>
    </Body>
  );
}
export function FreeGoals() {
  const { data, save, guard, busy, t, open, route, remember } = useApp(),
    now = new Date().getFullYear(),
    year = route.challengeYear || now,
    a = annual(data, year);
  const [editing, edit] = useState(false);
  const inputRef=useRef(null);
  const [value, set] = useState(String(a.goal || ""));
  useEffect(() => set(String(a.goal || "")), [year, a.goal]);
  const changed = value !== String(a.goal || "");
  guard.current = changed ? "dirty" : null;
  const years = [
    ...new Set([
      ...Object.keys(data.settings.goals || {})
        .map(Number)
        .filter((y) => y > 0 && y < now),
      ...Object.keys(data.years || {})
        .map(Number)
        .filter((y) => y < now),
      ...data.books.flatMap((b) =>
        (b.readings || [])
          .map((r) => Number(r.finished?.slice(0, 4)))
          .filter((y) => y && y < now),
      ),
    ]),
  ].sort((a, b) => b - a);
  const {yearGestures}=useYearSwipe(year,()=>[now+10,Math.min(now-10,years.at(-1) || now)],next=>{
    if(editing || busy) return;
    remember({challengeYear:next,...(years.includes(next)?{year:next}:{})});
  });
  const past = years.includes(route.year) ? route.year : years[0];
  const archived = past ? annual(data, past) : null;
  return (
    <Body>
      <YearPrompt />
      <View {...yearGestures} testID="free-challenge">
      <Card title={year + " Reading Challenge"}>
        <Meter
          t={t}
          n={a.rows.length}
          target={a.goal}
          year={year}
          action={
            !editing && year===now && !a.fixed ? (
              <Button
                tone="soft"
                accessibilityLabel="Edit Book Goal"
                onPress={() => edit(true)}
              >
                ✎
              </Button>
            ) : null
          }
        />
        {editing && !a.fixed && (
          <GoalDialog inputRef={inputRef} onClose={()=>{set(String(a.goal||""));edit(false)}}>
            <Field inputRef={inputRef} keyboardType="number-pad" selectTextOnFocus title="Books To Read" value={value} set={set}/>
            <View style={{...wrap,justifyContent:"center"}}>
          <Button
            tone="save"
            disabled={
              !changed ||
              busy ||
              !Number.isInteger(+value) ||
              +value < 1 ||
              +value > 10000
            }
            onPress={async () => {
              if (
                await save((d) => {
                  d.settings.goals = {
                    ...d.settings.goals,
                    [year]: Number(value),
                  };
                })
              ) {
                set(String(+value));
                edit(false);
              }
            }}
          >
            Save
          </Button>
          <Button
            disabled={busy}
            tone="soft"
            onPress={() => {
              set(String(a.goal || ""));
              edit(false);
            }}
          >
            Cancel
          </Button>
            </View>
          </GoalDialog>
        )}
      </Card>
      </View>
      <Card title={year + " Year in Books"}>
        <Label>{a.rows.length} Completed</Label>
        {a.rows.map(({ book, finished }, i) => (
          <BookRow small key={book.id + finished + i} book={book} />
        ))}
      </Card>
      {archived && (
        <>
          <Card title="Year In Books Archive">
            <Select
              title="Select Year"
              value={past === years[0] ? "" : String(past)}
              all={String(years[0])}
              options={years.slice(1).map(String)}
              set={(v) => remember({ year: Number(v) || years[0] })}
            />
            <Label>
              {archived.rows.length +
                (archived.goal ? " / " + archived.goal : "") +
                " Completed"}
            </Label>
            <YearControls year={past} archive={archived} />
          </Card>
          <Reports joined={false}
            t={t}
            year={past}
            mark={archived.state === "locked" ? " 🔒" : ""}
            rows={archived.rows}
            genres={genreLabels}
            media={media}
            onMore={() => open("All Genres", { year: past })}
          />
          {archived.rows.map(({ book, finished }, i) => (
            <BookRow key={book.id+finished+i}
              small compact
              book={book}
              action={() =>
                open(
                  "Book Details",
                  archived.fixed ? { snapshot: book } : { id: book.id },
                )
              }
            />
          ))}
        </>
      )}
    </Body>
  );
}
export function FreeManage() {
  const { data, plan, account, open, save, guard, busy } = useApp();
  const [name, set] = useState(data.settings.libraryName),
    [theme, choose] = useState(data.settings.theme);
  const dirty =
    name !== data.settings.libraryName || theme !== data.settings.theme;
  guard.current = dirty ? "dirty" : null;
  return (
    <Body
      actions={
        <Button
          disabled={busy || !dirty || !name.trim()}
          tone="save"
          onPress={async () => {
            if (
              await save((d) => {
                d.settings.libraryName = name.trim();
                d.settings.theme = theme;
              })
            )
              set(name.trim());
          }}
        >
          Save
        </Button>
      }
    >
      <Card title="Account & Updates">
        <View style={{flexDirection:"row",alignItems:"center",gap:8}}>
          <View style={fill}><Label>{account.email}</Label>
            <Label>{plan.archive ? "Monthly Premium ended · " : ""}{data.books.length} of {(plan?.limits||freeMobileLimits).books} books</Label>
          </View>
          <MembershipBadge tier="free"/>
        </View>
        <Label>{data.used} of {(plan?.limits||freeMobileLimits).savedIsbnScans} saved ISBN scans used</Label>
        <PremiumPreview />
        {!dirty && <LimitedActions />}
      </Card>
      <Card title="Profile & Appearance">
        <Field title="Library Name" maxLength={100} value={name} set={set} />
        <Choices options={freeStarterThemes} value={theme} set={choose} />
      </Card>
      <Card title="Organization">
        {["collections", "shelves"].map((k) => (
          <Button key={k} onPress={() => open("Organization", { kind: k })}>
            {k === "collections" ? "Collections" : "Virtual Bookshelves"}
          </Button>
        ))}
      </Card>
      <FreeHealth />
    </Body>
  );
}

export function FreeHealth() {
  const { data, open } = useApp();
  const fields = audit(data.books, data.settings)
    .flatMap((x) => x.fields)
    .filter((x) => !x.optional);
  const first = fields.find((x) => x.missing.length);
  const total = fields.reduce((s, x) => s + x.total, 0),
    missing = fields.reduce((s, x) => s + x.missing.length, 0);
  return (
    <Card title="Collection Health">
      <Label>
        {total ? Math.floor((100 * (total - missing)) / total) : 0}% Complete
      </Label>
      {first && (
        <>
          <Label>{first.l}</Label>
          <BookRow
            book={first.missing[0]}
            action={() => open("Edit Book", { id: first.missing[0].id })}
          />
        </>
      )}
    </Card>
  );
}
