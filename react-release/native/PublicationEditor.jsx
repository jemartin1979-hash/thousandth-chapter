import React, { useState } from "react";
import { View } from "react-native";
import { Picker } from "@react-native-picker/picker";
import DatePicker from "@react-native-community/datetimepicker";
import { Button, Body, Card, Field, Label, wrap, useApp } from "./ui";
import {
  publicationMonths,
  publicationDateParts,
  publicationDateValue,
  publicationDateLabel,
} from "./publication";
import { today } from "./model";
export function Publication({ value, cancel, apply }) {
  const { t } = useApp();
  const [part, set] = useState(() => publicationDateParts(value)),
    [calendar, show] = useState(false);
  const { year, month, date, mode, custom } = part;
  const edit = (patch) => set((old) => ({ ...old, ...patch }));
  const result = publicationDateValue(mode, year, month, date, custom);
  const options = [
    ["year", "Year Only"],
    ["month", "Month and Year"],
    ["full", "Full Date"],
    ["unknown", "Unknown"],
  ];
  if (publicationDateParts(value).mode === "custom")
    options.push(["custom", "Original / Custom Date"]);
  return (
    <Body compact>
      <Card compact gap={5} title="Publication Date">
        <View style={wrap}>
          {options.map(([id, name]) => (
            <Button compact
              key={id}
              small
              tone={id === mode ? "selected" : "plain"} selected={id===mode}
              onPress={() => {
                show(false);
                edit({ mode: id });
              }}
            >
              {name}
            </Button>
          ))}
        </View>
        {mode === "month" && (
          <>
            <Label bold>Month</Label>
            <Picker
              accessibilityLabel="Publication Month"
              style={{ color: t.ink, height:40 }} dropdownIconColor={t.ink}
              selectedValue={month}
              onValueChange={(month) => edit({ month })}
            >
              <Picker.Item label="Select Month" value="" />
              {publicationMonths.map((name, i) => (
                <Picker.Item
                  key={name}
                  label={name}
                  value={String(i + 1).padStart(2, "0")}
                />
              ))}
            </Picker>
          </>
        )}
        {["year", "month"].includes(mode) && (
          <Field compact
            title="Publication Year"
            value={year}
            maxLength={4}
            keyboardType="number-pad"
            set={(year) => edit({ year })}
          />
        )}
        {mode === "full" && (
          <>
            <Field compact
              title="Full Publication Date"
              placeholder="YYYY-MM-DD"
              value={date}
              set={(date) => edit({ date })}
            />
            <Button compact tone="soft" onPress={() => show(!calendar)}>
              Choose From Calendar
            </Button>
            {calendar && (
              <DatePicker
                mode="date"
                value={result ? new Date(result + "T12:00:00") : new Date()}
                onChange={(event, d) => {
                  show(false);
                  if (d && event?.type !== "dismissed")
                    edit({ date: today(d) });
                }}
              />
            )}
          </>
        )}
        {mode === "custom" && (
          <Field compact
            title="Original Date"
            value={custom}
            set={(custom) => edit({ custom })}
          />
        )}
        <Label>
          {result === null
            ? "Enter a valid publication date."
            : result
              ? publicationDateLabel(result)
              : "No publication date"}
        </Label>
        <View style={wrap}>
          <Button compact
            tone="save"
            disabled={result === null}
            onPress={() => {
              if (result !== null) apply(result);
            }}
          >
            Apply
          </Button>
          <Button compact tone="soft" onPress={cancel}>
            Cancel
          </Button>
        </View>
      </Card>
    </Body>
  );
}
