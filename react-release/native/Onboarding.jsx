import React, { useState } from "react";
import { View } from "react-native";
import {
  profileComplete,
  profilePrefill,
  profilePhotoValid,
} from "./profileRules";
import { catalogLanguage, preferredBookLanguage } from "./ranking";
import { themes } from "./rules";
import { DEFAULT_THEME } from "./palette";
import { betaCandidate } from "./releaseChannel";
import { Avatar } from "./Avatar";
import { Select } from "./Books";
import { Body, Card, Label, Field, Button, Choices, useApp, row } from "./ui";
export function setupStage(s) {
  if (!profileComplete(s.userProfile)) return "profile";
  return s.onboardingComplete === false ? "library" : null;
}
export function cleanProfile(p, language) {
  if (!profileComplete(p))
    throw Error("Enter first and last names of up to 60 characters each.");
  if (p.photo && !profilePhotoValid(p.photo))
    throw Error("Choose a valid profile photo.");
  if (!catalogLanguage.has(language)) throw Error("Choose a book language.");
  return {
    userProfile: {
      ...p,
      firstName: p.firstName.trim(),
      lastName: p.lastName.trim(),
      photo: p.photo || "",
    },
    recommendationLanguage: language,
  };
}
export function setupLibrary(s, input, skip, year = new Date().getFullYear()) {
  if (s.onboardingComplete !== false)
    throw Error("Library setup has already finished.");
  const libraryName = skip ? "My Personal Library" : input.libraryName.trim();
  const ownershipGoal = skip ? 1000 : Number(input.ownershipGoal),
    goal = skip ? 50 : Number(input.readingGoal),
    theme = skip ? DEFAULT_THEME : input.theme;
  if (!libraryName || libraryName.length > 100)
    throw Error("Choose a library name up to 100 characters.");
  if (
    !Number.isInteger(ownershipGoal) ||
    ownershipGoal < 1 ||
    ownershipGoal > 100000
  )
    throw Error("Choose a physical collection goal from 1 to 100,000.");
  if (!Number.isInteger(goal) || goal < 1 || goal > 10000)
    throw Error("Choose an annual reading goal from 1 to 10,000.");
  if (!Object.hasOwn(themes, theme)) throw Error("Choose a library theme.");
  Object.assign(s, {
    libraryName,
    ownershipGoal,
    goals: { ...s.goals, [year]: goal },
    theme,
    onboardingComplete: true,
    librarySetupSkipped: skip === true,
  });
}
export function Setup({ stage, preview }) {
  const { account, data, busy, save, logout } = useApp();
  const [profile, set] = useState(() =>
    profilePrefill(account, data.settings.userProfile),
  );
  const [lang, choose] = useState(() => preferredBookLanguage(data.settings));
  const [avatarEpoch, resetAvatar] = useState(0);
  const [library, change] = useState({
    libraryName: "My Personal Library",
    ownershipGoal: "1000",
    readingGoal: "50",
    theme: DEFAULT_THEME,
  });
  // A profile photo is optional. Never gate onboarding or sign-out on
  // an unresolved permission, picker, capture, or image encoding call.
  const disabled = busy;
  const finish = async (skip) => {
    if (await save((d) => setupLibrary(d.settings, library, skip)))
      preview(null);
  };
  return (
    <Body
      actions={
        <>
          {stage === "profile" ? (
            <Button
              tone="save"
              disabled={disabled || !profileComplete(profile)}
              onPress={() => {
                resetAvatar(n => n + 1);
                return save((d) => {
                  Object.assign(d.settings, cleanProfile(profile, lang));
                });
              }}
            >
              Continue
            </Button>
          ) : (
            <>
              <Button disabled={disabled} tone="save" onPress={() => finish(false)}>
                Start My Library
              </Button>
              <Button disabled={disabled} tone="soft" onPress={() => finish(true)}>
                Skip for Now
              </Button>
            </>
          )}
          <Button disabled={disabled} tone="soft" onPress={logout}>
            Sign Out
          </Button>
        </>
      }
    >
      <Label big>Welcome to The Thousandth Chapter</Label>
      {stage === "profile" ? (
        <Card title="Create Your Profile">
          <Label>
            Enter your first name, last name and book language. A photo is
            optional.{!betaCandidate && " Changes stay on this device during private review."}
          </Label>
          <Avatar
            key={avatarEpoch}
            profile={profile}
            change={(photo) => set((p) => ({ ...p, photo }))}
          />
          {["firstName", "lastName"].map((key, i) => (
            <Field
              key={key}
              title={i ? "Last Name" : "First Name"}
              maxLength={60}
              value={profile[key]}
              set={(v) => set((p) => ({ ...p, [key]: v }))}
            />
          ))}
          <Select
            title="Book Language"
            value={lang === "en" ? "" : lang}
            all="English"
            options={[...catalogLanguage]
              .filter(([id]) => id !== "en")
              .map(([id, x]) => ({ id, name: x.name }))}
            set={(v) => choose(v || "en")}
          />
          <Label>Book Language only affects Recommended for You.</Label>
        </Card>
      ) : (
        <Card title="Make It Yours">
          <Label>
            Personalize your library now or change these settings later.
          </Label>
          {["libraryName", "ownershipGoal", "readingGoal"].map((key, i) => (
            <Field
              key={key}
              title={
                [
                  "Library Name",
                  "Physical Book Collection Goal",
                  "Annual Reading Goal",
                ][i]
              }
              maxLength={i ? 6 : 100}
              numeric={i > 0}
              value={library[key]}
              set={(v) => change({ ...library, [key]: v })}
            />
          ))}
          <Label bold>Theme</Label>
          <Choices
            options={Object.keys(themes)}
            value={library.theme}
            set={(theme) => {
              change({ ...library, theme });
              preview(theme);
            }}
          />
          <View style={row}>
            {themes[library.theme].map((color, i) => (
              <View
                key={i}
                style={{
                  backgroundColor: color,
                  height: 28,
                  flex: 1,
                  borderRadius: 6,
                }}
              />
            ))}
          </View>
        </Card>
      )}
    </Body>
  );
}
