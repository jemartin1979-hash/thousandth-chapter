import "./launchScreen";
import { registerRootComponent } from "expo";
import App from "./App";
import {installPreviewVault} from "./sharing";
installPreviewVault(require("./previewVault").nativeVault());
registerRootComponent(App);
