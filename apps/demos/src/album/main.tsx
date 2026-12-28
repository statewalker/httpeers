import { renderPage } from "../ui/render.js";
import { AlbumApp } from "./album-app.js";
import { readVisit } from "./visit.js";

renderPage(<AlbumApp visit={readVisit(new URL(location.href))} />);
