# EvidenceGuard
## Digital Evidence Integrity & Physical Access Monitoring System

**Project Type:** Academic Information Security Prototype  
**Domains:** Digital Forensics, Information Security, IoT, File Integrity Monitoring  
**Current Stage:** Backend, database, SHA-256 module and dashboard implemented and tested locally. Virtual hardware simulation tested. ESP32-to-backend integration, physical hardware and online deployment are pending.

---

## 1. Project Overview

EvidenceGuard is an academic hardware-and-software prototype that combines physical access event monitoring for a small evidence-storage box with SHA-256-based integrity verification for digital files.

The project has two main parts:

1. **Physical access monitoring:** An ESP32-based device monitors box-opening events and access decisions. The planned physical setup uses an RFID reader and a magnetic reed switch.
2. **Digital file integrity monitoring:** The administrator uploads a file through the dashboard. The server calculates its SHA-256 hash and registers it. During later verification, the file is uploaded again, the hash is recalculated and compared with the registered reference hash.

A web dashboard brings the event history and file-verification results together.

> **Scope note:** EvidenceGuard is an academic prototype. It is not a certified chain-of-custody system and must not be described as tamper-proof or legally certified.

---

## 2. Problem Statement

Digital evidence stored on computers or removable media needs to remain unchanged after it has been registered. At the same time, access to the physical storage location should be monitored and recorded.

When file-integrity checks and physical access records are handled separately, it can be difficult to review both types of activity in one place. EvidenceGuard aims to demonstrate a low-cost prototype that combines physical access event monitoring, file-integrity verification, and a centralized dashboard.

---

## 3. Project Objectives

- Monitor opening and closing events of a small evidence-storage box.
- Identify registered and unregistered RFID cards.
- Record access decisions and box events with server-generated timestamps.
- Register digital files by calculating their SHA-256 hashes.
- Verify files later by recalculating and comparing their hashes.
- Display hardware events and file-verification results in a web dashboard.
- Maintain an organized event history for review.

---

## 4. Main Functional Modules

### 4.1 Physical Access Monitoring

Planned physical hardware:

- ESP32 microcontroller
- RC522 RFID reader and RFID cards/keyfobs
- Magnetic reed switch for box-lid state detection
- Buzzer for configured warning events
- OLED display for device status

The ESP32 will send event information to the Node.js backend over Wi-Fi using HTTP requests, authenticated with a device API key.

### 4.2 RFID Identification

The physical RC522 reader is intended to read a card UID. The ESP32 sends only the UID to the backend. **The server decides** whether the card is registered and active:

- Registered and active card: access-granted decision.
- Unregistered or disabled card: access-denied decision. If the card is registered but disabled, the owner name is still recorded.

**Current simulation limitation:** The Wokwi prototype uses two push buttons to simulate registered and unregistered RFID decisions. These buttons do not read real RFID cards. The backend decision logic has been tested separately by sending requests directly to the API.

### 4.3 Evidence Box Monitoring

The planned physical magnetic reed switch will detect whether the box lid is open or closed. The ESP32 will report the state change to the backend. The buzzer and OLED can provide local feedback.

**Current simulation limitation:** A push button on GPIO 18 is used as a convenient toggle for OPEN/CLOSED testing. This is not the same electrical behavior as a physical reed switch. The physical implementation must be tested and programmed for the actual sensor wiring.

### 4.4 Digital File Integrity Verification

Workflow:

1. The administrator selects a sample evidence file in the dashboard.
2. The server calculates its SHA-256 hash (the file is processed in memory and is **not stored**).
3. The file name, size and hash are registered in the database.
4. During later verification, the file is uploaded again and the hash is recalculated.
5. The new hash is compared with the registered reference hash.

Possible results:

- **MATCH:** The calculated hash matches the registered hash.
- **CHANGED:** The calculated hash differs from the registered hash.
- **UNAVAILABLE:** No file was provided, so the file could not be checked.

A renamed file with unchanged contents produces the same SHA-256 hash. A changed file produces a different hash.

> SHA-256 is a cryptographic hash function, not encryption. It does not prevent a file from being edited. It helps detect changes when compared against a trusted reference hash.

### 4.5 Web Dashboard

The React dashboard provides:

- Administrator sign-in
- Box status and physical access event history
- Granted and denied card decisions
- RFID card registration, enabling and disabling
- Evidence file registration, verification and deletion of registered records
- Verification log with timestamps
- Light and dark themes

---

## 5. Technology Stack

| Area | Technology |
|---|---|
| Microcontroller | ESP32 |
| Firmware development | Arduino framework / Arduino IDE |
| RFID reader | RC522 / MFRC522 |
| Physical sensor | Magnetic reed switch |
| Display | 0.96-inch OLED, SSD1306 I2C |
| Alert | Buzzer |
| Virtual hardware testing | Wokwi |
| Frontend | React + Vite |
| Backend | Node.js + Express |
| Real-time updates | Socket.IO (`socket.io`, `socket.io-client`) |
| Database | MongoDB Atlas (Mongoose) |
| Authentication | JWT (administrator), API key (device) |
| Password hashing | bcryptjs |
| File upload handling | multer (in-memory) |
| File hashing | SHA-256 using Node.js `crypto` |
| API testing | PowerShell (`Invoke-RestMethod`, `curl.exe`) |
| Code editor | Visual Studio Code |
| Version control | Git and GitHub |

The backend, database, SHA-256 module and dashboard have been implemented and tested locally.

---

## 6. Current Virtual Hardware Pin Configuration

The current Wokwi ESP32 simulation uses these pin assignments:

| Component | ESP32 pin |
|---|---|
| Box-monitoring simulation button | GPIO 18 |
| Buzzer positive | GPIO 23 |
| Buzzer negative | GND |
| Registered-card simulation button | GPIO 25 |
| Unregistered-card simulation button | GPIO 26 |
| OLED SDA | GPIO 21 |
| OLED SCL | GPIO 22 |
| OLED VCC | 3V3 |
| OLED GND | GND |

All three virtual buttons use `INPUT_PULLUP` and are connected between their assigned GPIO and GND.

These are the current simulation connections. Confirm the actual ESP32 board pinout and each physical component's electrical requirements before building the physical circuit.

---

## 7. Current Development Status

### Completed: Wokwi Virtual Hardware Simulation

- ESP32 Arduino project runs in Wokwi.
- GPIO 18 button toggles the simulated box state between OPEN and CLOSED.
- GPIO 25 / GPIO 26 buttons simulate registered / unregistered card decisions.
- OLED and buzzer provide feedback for the simulated events.

### Completed: Backend and Dashboard (tested locally)

- Node.js + Express backend connected to MongoDB Atlas.
- Collections: users, rfidcards, accessevents, boxevents, filerecords, verificationlogs, synclogs, loginattempts, auditlogs.
- Tamper-evident append-only audit log (`auditlogs`) chained with HMAC-SHA256 (`AUDIT_HMAC_SECRET`), fail-closed logging for critical admin mutations, integrity verification (`GET /api/audit/verify`), external checkpoint export (`GET /api/audit/checkpoint`), and an admin-only Audit Logs page.
- Three-failure temporary login lockout (5 minutes) backed by MongoDB (`loginattempts`), with constant-time unknown-username handling and CLI unlock (`unlockUser.js`).
- Role-based access control (`admin` and `viewer` roles) enforced on backend routes, with admin-only user management (`/api/users`, `createUser.js`).
- Offline batch sync endpoint (`POST /api/events/sync`, protected by `x-api-key`) supporting up to 100 events per batch using `(deviceId, bootId, seq)` deduplication, `droppedCount` tracking, and dynamic sequence-gap reporting (`GET /api/events/sync-logs`).
- Real-time Overview updates via Socket.IO (authenticated with the user's JWT, restricted to `http://localhost:5173`, with a 5-second polling fallback).
- Box-event and access-event APIs. The server decides GRANTED or DENIED and creates the timestamps.
- ESP32 endpoints are protected by a device API key.
- Administrator login using JWT; dashboard APIs require a valid token.
- SHA-256 file registration and verification with MATCH, CHANGED and UNAVAILABLE results. Files are not stored, only name, size and hash.
- React + Vite dashboard: sign-in, overview, RFID card management, evidence file registration/verification/deletion, dark theme.

### Not Yet Completed

- ESP32 firmware sending real HTTP requests to the backend
- Online deployment (the system currently runs on localhost)
- Physical ESP32 circuit, RC522 RFID reading and reed switch integration
- Network-failure and invalid/duplicate event testing
- Final documentation and security testing

**Do not describe the virtual push-button RFID test as a completed physical RFID implementation.**

---

## 8. System Architecture

```text
PHYSICAL / VIRTUAL HARDWARE
ESP32
  |
  |-- RFID Reader (physical RC522; buttons in simulation)
  |-- Reed Switch (physical; button in simulation)
  |-- OLED Display
  |-- Buzzer
  |
  | Wi-Fi / HTTP  (x-api-key header)
  v
NODE.JS + EXPRESS BACKEND
  |
  |-- Event APIs (device API key)
  |-- Access-decision handling
  |-- File-integrity APIs (SHA-256, MATCH / CHANGED / UNAVAILABLE)
  |-- Card management APIs
  |-- Login (JWT) and route protection
  |
  v
MONGODB ATLAS
  |
  |-- users
  |-- rfidcards
  |-- accessevents
  |-- boxevents
  |-- filerecords
  |-- verificationlogs

REACT DASHBOARD (administrator, JWT)
  |
  |-- Overview: box status, access decisions, box events
  |-- RFID cards
  |-- Evidence files and verification log
```

---

## 9. Database Collections

| Collection | Purpose |
|---|---|
| `users` | Administrator accounts (password stored as a bcrypt hash) |
| `rfidcards` | Registered card identifiers, owner and status |
| `accessevents` | Access-granted and access-denied records |
| `boxevents` | Box opening and closing events |
| `filerecords` | File name, size and registered SHA-256 hash |
| `verificationlogs` | File-verification attempts and results |
| `synclogs` | Offline sync batch summaries when `droppedCount`, invalid items, or server errors occur |
| `loginattempts` | Failed login counters and temporary 5-minute lockout timestamps |
| `auditlogs` | Append-only HMAC-SHA256 chained audit records for auth, users, cards, and files |

The backend generates authoritative timestamps (`createdAt`). Any `deviceReportedAt` value sent during offline sync is stored separately as untrusted device-reported time and is not used for audit timestamps.

---

## 10. Development Roadmap

### Phase 1 — Hardware Proof of Concept

- Virtual tests completed in Wokwi.
- Physical hardware assembly and testing remain pending.

### Phase 2 — Backend Development (completed locally)

- Express project, MongoDB connection, models and event APIs.
- Server-generated timestamps and server-side access decisions.
- Device API key and administrator JWT login.

### Phase 3 — Digital File Integrity (completed locally)

- SHA-256 registration and verification.
- Tested: unchanged, renamed, modified and missing-file cases.

### Phase 4 — React Dashboard (completed locally)

- Sign-in, overview, card management, file registration and verification, verification log, dark theme.

### Phase 5 — Integration and Security Testing (pending)

- Connect ESP32 to the backend over Wi-Fi/HTTP.
- Integrate the physical RC522 and reed switch.
- Test network disconnection and reconnection behavior.
- Test invalid and duplicate events.
- Deploy online and secure the deployment.
- Document test cases, results, and limitations.

---

## 11. Test Scenarios

| Test | Expected result | Status |
|---|---|---|
| ESP32 starts (Wokwi) | Startup message appears | Passed |
| Simulated box button toggled | OPEN/CLOSED state changes | Passed |
| Registered-card simulation button | ACCESS GRANTED | Passed |
| Unregistered-card simulation button | ACCESS DENIED | Passed |
| Device request without API key | Rejected (401) | Passed |
| Card UID sent for active card | GRANTED with owner name | Passed |
| Card UID sent for disabled card | DENIED, owner recorded | Passed |
| Unknown card UID | DENIED | Passed |
| Duplicate card registration | Rejected (409) | Passed |
| Unmodified registered file verified | MATCH | Passed |
| Modified registered file verified | CHANGED | Passed |
| File renamed without changing contents | MATCH | Passed |
| No file provided for verification | UNAVAILABLE | Passed |
| Dashboard API request without login | Rejected (401) | Passed |
| Wrong administrator password | Rejected (401) | Passed |
| Hardware loses network connection | Failure is handled and documented | Pending |
| Physical RC522 and reed switch | Events reach the backend | Pending |

---

## 12. Security Considerations and Limitations

1. **Basic RFID UID is not strong authentication.** Card identifiers can potentially be copied or emulated. The prototype should not claim that UID-only RFID prevents cloning.
2. **Hashing does not prevent file modification.** SHA-256 only helps identify a difference when compared against a trusted reference.
3. **Reference-hash protection matters.** If an attacker can modify both the file and its stored reference hash, a simple comparison may not reveal the change. Restrict database access and consider independently protected or digitally signed audit records as a future enhancement.
4. **Deleting a registered file record removes its reference hash.** Past verification logs are kept, and the deletion is recorded in the tamper-evident audit log.
5. **A box-opening event does not identify the person.** Interpret box events together with RFID decisions.
6. **Device communication must be protected.** The ESP32 authenticates with an API key. Use TLS (HTTPS) beyond a trusted local test network.
7. **Dashboard access uses role-based authorization (`admin` and `viewer`).** `viewer` accounts have read-only access to events, cards, and file logs; only `admin` accounts can modify cards, manage evidence files, or manage users.
8. **The dashboard session token is stored in the browser for the session only.** It is cleared when the tab is closed or when the user logs out.
9. **Use server-side timestamps.** The backend creates authoritative event timestamps.
10. **Secrets are kept out of the repository.** The database connection string, device API key and JWT secret are stored in an environment file that is not committed.
11. **This is not a certified forensic chain-of-custody product.** It is an academic prototype and does not guarantee legal admissibility or tamper-proof evidence handling.
12. **Offline access decisions use the card list at sync time.** When an RFID event is queued offline and later sent to `/api/events/sync`, the server evaluates `GRANTED` or `DENIED` using the `rfidcards` list at the moment of sync, not at the moment the card was tapped. Synced events are labeled `offline-sync` in the dashboard.

---

## 13. Expected Outcome

A working academic prototype that demonstrates:

- Physical or simulated monitoring of evidence-box access events
- RFID-based access decisions made by the server
- SHA-256-based file-integrity registration and verification
- Centralized event and verification records
- A React dashboard for reviewing system activity
- Documented testing, security considerations, and limitations

---

## 14. Running the Project Locally

Requirements: Node.js, a MongoDB Atlas cluster.

**Backend** (`backend` folder): create a `.env` file with `PORT`, `MONGODB_URI`, `DEVICE_API_KEY`, `JWT_SECRET` and `AUDIT_HMAC_SECRET`, then:

```text
npm install
node createAdmin.js <username> <password>
npm run dev
```

**Frontend** (`frontend` folder):

```text
npm install
npm run dev
```

The backend runs on `http://localhost:5000` and the dashboard on `http://localhost:5173`.

---

## 15. Development Handover

- Project name: **EvidenceGuard**.
- Backend, MongoDB, login, SHA-256 module and React dashboard are implemented and tested locally.
- Virtual hardware prototype: Wokwi. Pin assignments are listed in Section 6.
- OLED uses the Adafruit SSD1306 and Adafruit GFX libraries.
- Virtual push buttons simulate sensor and RFID decisions; they are not physical RC522 or reed-switch tests.
- The ESP32 sends `deviceId`, and either `state` (box events) or `cardUid` (access events), with the `x-api-key` header.
- The next major tasks are connecting the ESP32 firmware to the backend, deploying the system online, and testing the physical hardware.
- Continue with beginner-friendly, step-by-step instructions. Verify each step before moving to the next.

---

**Project:** EvidenceGuard  
**Document:** README.md  
**Status:** Updated to reflect the locally tested backend and dashboard, and the remaining integration work.