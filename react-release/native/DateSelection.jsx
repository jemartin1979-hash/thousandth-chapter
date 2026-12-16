import React, { useState } from "react";
import { Platform, View } from "react-native";
import DatePicker from "@react-native-community/datetimepicker";
import { Button, wrap } from "./ui";

// Android's native dialog confirms or dismisses itself. iOS emits intermediate
// changes while navigating the calendar; keep those local until Done.
export function DateSelection({ value, onChange, ...props }) {
  const [draft, setDraft] = useState(value);
  if (Platform.OS !== "ios")
    return <DatePicker {...props} value={value} onChange={onChange}/>;
  return (
    <View style={{gap:5}}>
      <DatePicker {...props} mode="date" display="inline" value={draft}
        onChange={(event, date) => {
          if (date && event?.type !== "dismissed") setDraft(date);
        }}/>
      <View style={wrap}>
        <Button compact tone="save" onPress={() => onChange({type:"set"}, draft)}>Done</Button>
        <Button compact tone="soft" onPress={() => onChange({type:"dismissed"}, undefined)}>Cancel</Button>
      </View>
    </View>
  );
}
