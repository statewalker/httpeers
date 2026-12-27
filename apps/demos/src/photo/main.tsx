import { readGuestVisit } from "../shared/scenario-link.js";
import { renderPage } from "../ui/render.js";
import { Computer } from "./computer.js";
import { Phone } from "./phone.js";

const guest = readGuestVisit(new URL(location.href), localStorage);
renderPage(guest == null ? <Computer /> : <Phone />);
