import {editionGold} from "./Symbols";
import React from "react";
import { View, Text } from "react-native";
import Svg, { Path } from "react-native-svg";
import { badgeStyle, ownsCopy, lendableCopy } from "./rules";
import { bookCompletionPercent, media } from "../port/core";

export function badgeRows(b) {
  const held = ownsCopy(b),
    audio = media(b) === "audio";
  const active = b.sourceId
    ? b.sharedReading === true || b.readingStatus === true
    : b.status === "Reading";
  const percent = active && !b.sourceId ? bookCompletionPercent(b) : null;
  const format = String(b.format || "").trim();
  const regular = [],
    special = [];
  const add = (label, condition, group = regular) => {
    if (!condition) return;
    const activity = label === "Reading" && active;
    const style = badgeStyle(label);
    group.push({
      label,
      activity,
      percent: activity ? percent : null,
      color: group === special ? editionGold : style.color,
      path: activity && audio ? badgeStyle("Audiobook").path : style.path,
      description: activity
        ? "Reading " +
          (audio ? "audiobook" : "book") +
          (percent == null ? "" : ", " + percent + "%")
        : label,
    });
  };
  add("Owned", held);
  add(format, format);
  add("Read", b.status === "Finished");
  add("Reading", active);
  add("Borrowed", b.borrowed);
  add("Book Club", b.bookClub);
  add("TBR", b.tbr);
  add("Wishlist", b.wishlist);
  add("Signed Copy", held && b.signed, special);
  add("First Edition", held && b.firstEdition, special);
  add("ARC", held && b.arc === true, special);
  add("Lendable", lendableCopy(b));
  return [regular, special].filter((group) => group.length);
}
export function Badges({ book, centered }) {
  return <BadgeGroups groups={badgeRows(book)} centered={centered} />;
}
export function BadgeGroups({ groups, centered }) {
  return (
    <View style={{ gap: 4 }}>
      {groups.map((group, i) => (
        <View
          key={i}
          style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: centered ? "center" : "flex-start", gap: 4 }}
        >
          {group.map(
            ({ label, path, color, activity, percent, description }, j) => (
              <View
                key={j}
                accessible
                accessibilityLabel={description}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 4,
                  overflow: "hidden",
                  maxWidth: "100%",
                  borderWidth: 1,
                  borderColor: activity ? "#b59a43" : "transparent",
                  backgroundColor: activity ? "white" : color,
                  borderRadius: 13,
                  paddingHorizontal: 6,
                  paddingVertical: 3,
                }}
              >
                {percent != null && (
                  <View
                    style={{
                      position: "absolute",
                      left: 0,
                      top: 0,
                      bottom: 0,
                      width: percent + "%",
                      backgroundColor: "#fff0a1",
                    }}
                  />
                )}
                <Svg width={14} height={14} viewBox="0 0 24 24">
                  <Path
                    d={path}
                    fill="none"
                    stroke={color===editionGold?"#493311":activity?"#000000":"#211a29"}
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </Svg>
                <Text
                  style={{
                    flexShrink: 1,
                    color: color===editionGold?"#493311":activity?"#000000":"#211a29",
                    fontSize: 12,
                    fontWeight: "600",
                  }}
                >
                  {label}
                </Text>
                {percent != null && (
                  <Text style={{ color: color===editionGold?"#493311":activity?"#000000":"#211a29", fontSize: 11 }}>
                    {percent + "%"}
                  </Text>
                )}
              </View>
            ),
          )}
        </View>
      ))}
    </View>
  );
}
