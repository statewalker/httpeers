# @statewalker/httpeers-join

## 0.10.0

### Minor Changes

- 0654bdf: Invitation links can carry the invitation in the fragment (`joinUrl(page, blob, { in: "fragment" })`),
  which the page's server never receives. A session, the paste field and the QR scanners read it from the
  fragment or the query (`readJoinInputFromPage`); `joinUrl` still writes the query unless asked.
  
  A failed join says what to do next: the inviter's page could not be reached, or the invitation was used,
  expired, unknown or damaged. The original error is in the phase's new `detail`, which the join widget
  shows under "Technical details". A failed join can be tried again, with the same invitation: `reconnect()`
  does it, and the widget's button reads "Try again".

### Patch Changes

- Updated dependencies [0654bdf]
- Updated dependencies [df59cc3]
  - @statewalker/httpeers-member@0.10.0
  - @statewalker/httpeers-qr@0.1.4

## 0.9.2

### Patch Changes

- Release of the changes since the last published version:
  
  - @statewalker/httpeers-member ^0.9.1 -> ^0.9.2

## 0.9.1

### Patch Changes

- Release of the changes since the last published version:
  
  - @statewalker/httpeers-member ^0.9.0 -> ^0.9.1

## 0.9.0

### Minor Changes

- Release of the changes since the last published version:
  
  - @statewalker/httpeers-member crosses a breaking line

### Patch Changes

- Updated dependencies
  - @statewalker/httpeers-member@0.9.0

## 0.8.0

### Minor Changes

- Release of the changes since the last published version:
  
  - @statewalker/httpeers-member crosses a breaking line

### Patch Changes

- Updated dependencies [33e5e02]
- Updated dependencies [c9e0b6d]
- Updated dependencies [398f3f8]
- Updated dependencies [4ae30a0]
  - @statewalker/httpeers-member@0.8.0

## 0.7.0

### Minor Changes

- Release of the changes since the last published version:
  
  - @statewalker/httpeers-member crosses a breaking line

### Patch Changes

- Updated dependencies
  - @statewalker/httpeers-member@0.7.0

## 0.6.0

### Minor Changes

- Release of the changes since the last published version:
  
  - @statewalker/httpeers-member crosses a breaking line

### Patch Changes

- Updated dependencies
- Updated dependencies [8668d22]
- Updated dependencies [bd70fa2]
  - @statewalker/httpeers-member@0.6.0

## 0.5.0

### Minor Changes

- Release of the changes since the last published version:
  
  - @statewalker/httpeers-member crosses a breaking line

### Patch Changes

- Updated dependencies
- Updated dependencies [ec6a281]
  - @statewalker/httpeers-member@0.5.0

## 0.4.0

### Minor Changes

- Release of the changes since the last published version:
  
  - @statewalker/httpeers-member crosses a breaking line

### Patch Changes

- Updated dependencies [9075723]
- Updated dependencies [157fa32]
- Updated dependencies [1c11412]
- Updated dependencies [2e3e21f]
  - @statewalker/httpeers-member@0.4.0

## 0.3.2

### Patch Changes

- Release of the changes since the last published version:
  
  - @statewalker/httpeers-member ^0.3.1 -> ^0.3.2

## 0.3.1

### Patch Changes

- Release of the changes since the last published version:
  
  - @statewalker/httpeers-member ^0.3.0 -> ^0.3.1

## 0.3.0

### Minor Changes

- Release of the changes since the last published version:
  
  - @statewalker/httpeers-member crosses a breaking line

### Patch Changes

- Updated dependencies [0bdf79d]
  - @statewalker/httpeers-member@0.3.0

## 0.2.0

### Minor Changes

- Release of the changes since the last published version:
  
  - @statewalker/httpeers-member crosses a breaking line

### Patch Changes

- Updated dependencies
  - @statewalker/httpeers-member@0.2.0

## 0.1.4

### Patch Changes

- Release of the changes since the last published version:
  
  - @statewalker/httpeers-member ^0.1.4 -> ^0.1.5
  - files changed: README.md
- Updated dependencies
- Updated dependencies
  - @statewalker/httpeers-member@0.1.6
  - @statewalker/httpeers-qr@0.1.3
