import { readGuestVisit } from "../shared/scenario-link.js";
import { renderPage } from "../ui/render.js";
import { Guest } from "./guest.js";
import { Host } from "./host.js";

const guest = readGuestVisit(new URL(location.href), localStorage);
renderPage(guest == null ? <Host /> : <Guest visit={guest} />);
