# Smart Attendance Segregator

**Office of Innovation, Startup & Technology Transfer (VIT-IST) · Vellore Institute of Technology**  
Portal: https://smart-att-iic.web.app

Smart Attendance Segregator helps event teams, coordinators, administrators, and students manage event attendance, On-Duty (OD) records, ID card scanning, and **Innovation Week 2027** events in one place.

---

## How the System Works

### 1. Event Registration & Admin Management
- Administrators register events with their title, date, timing, and venue.
- Event details and timings can be edited later whenever schedules change.
- Administrators assign coordinators to specific events so each coordinator only manages their assigned sessions.
- Administrators can also review **IIC Member Status** by checking who attended and who missed an event (including uploading raw attendance Excel sheets when scanning was not used).
- An analytics view summarizes event counts and attendance trends over time.

### 2. Mobile ID Card Barcode Scanning
- Coordinators open the scanner from their mobile phone or computer and scan the barcode on the back of a VIT student ID card (manual entry is also available when needed).
- Duplicate scans for the same event are blocked automatically so a student is never counted twice.
- Each event includes a **Student List** option where the administrator can upload the registered participants' Excel sheet (Registration Number, Name, and Email ID):
  - **On-spot OFF:** Scans are checked against the uploaded student list. If a student is not registered, the scanner warns before recording.
  - **On-spot ON:** Any valid student ID card can be scanned directly without checking against a registered list.
- Live counters track **Total Scanned**, **Scan Date**, **Latest Scan Time**, **Registered**, **Registered Attended**, **On-spot Attended**, and **Registered - Didn't Attend**.
- Clicking any counter opens the matching student list to view or search.
- Only administrators can upload or delete students from the list, switch On-spot mode, or delete scanned entries.
- Scanned attendance can be downloaded directly as a clean Excel sheet containing the event name, date, time, venue, student registration number, name, scan date, and scan time.

### 3. School-Wise Excel Segregation (OD Processing)
- After events conclude, administrators upload one or more attendance Excel files together.
- The system reads event titles, dates, timings, and valid student registration numbers automatically — even when multiple events are stacked inside the same sheet.
- Duplicate entries within the same event and duplicate files are skipped automatically.
- Each student is sorted into their respective school based on the branch code in their registration number. Any unrecognized code is grouped separately so nothing is lost.
- The system generates one formatted Excel file per school (ordered chronologically with events, dates, timings, and branch-wise columns) along with a summary text report, packaged together in a single downloadable ZIP file.
- Completed segregations are saved in **Segregation History** for future reference.

### 4. Student OD Tracking Portal
- Students log in using their official **@vitstudent.ac.in** email address and their **Registration Number**.
- Each student can view only their own OD history — showing the event name, date, start time, and end time.
- Records are pulled exclusively from finalized **Segregation History** Excel sheets.
- Exact duplicate entries across multiple sessions are merged into one, while different timings on the same day remain listed separately.

### 5. Innovation Week 2027
A dedicated section of the portal built for **Innovation Week 2027** (`15–19 March 2027`):
- **Public Events Page:** Anyone can view the live countdown, the 5-day schedule timeline, all 24 official events with descriptions and photos, and filter events by **Status** (`Active`, `Upcoming`, `Completed`), **Date**, **Category**, or search text.
- **Coordinator Scanning:** Event coordinators sign in using their **VIT Mail ID** and **Registration Number** (credentials are activated by the Admin).
  - Standard coordinators see and scan only the events assigned to them.
  - The Admin sees and can scan all events, manage the Student List and On-spot mode, and delete entries if needed.
- **Clean Attendance Export:** Coordinators and administrators can download each event's attendance sheet with the event name at the top, date/time/venue on the second line, and each participant's registration number, name, scan date, and scan time below.

---

## School Mapping Overview

Students are automatically grouped into schools based on their 3-letter branch code in their registration number:

- **SENSE:** BVD, BEC, BML, BLC
- **SCOPE:** BBS, BDS, BCT, BCB, MIC, BAI, MID, BCI, BKT, BCE
- **SCORE:** BIT, BCA, BCS, MCA, MAG, BYB, BDE, MIS
- **SAS:** MDT, MSP
- **SELECT:** BEE, BEL, BEI, MAC
- **SMEC:** MMT, BMV, BST, BMA, BME, BMM
- **SBST:** BBT, MSI, MFI
- **SCE:** BCL, BCV
- **SHINE:** BHT
- **SCHEME:** BCM
- **VAIAL:** BAG
- **SSL:** BFN, BBC, BCC, BBP
- **VITBS:** BBA, MBA
- **HOT:** BHA
- **VSMART:** BVC, BAM
- **V-SIGN:** BID
- **V-SPARC:** BARC
- **UNKNOWN_SCHOOL:** Any unrecognized branch code

---

## Typical End-to-End Flow

1. **Admin registers the event** (name, date, time, venue) and optionally uploads the registered students' Excel list.
2. **Admin assigns coordinators** to the event.
3. **Coordinators scan student ID cards** during the event (or record on-spot entries when enabled).
4. **Admin downloads or segregates attendance** into school-wise Excel files inside a ZIP archive.
5. **Segregation History updates** automatically.
6. **Students sign in to the Student OD Tracking Portal** to view their accurate, duplicate-free OD history.

---

## Roles & Access

| Role | What They Can Do |
|---|---|
| **Public Visitor** | Browse Innovation Week 2027 countdown, 5-day timeline, and all 24 events. |
| **Student** | Sign in with `@vitstudent.ac.in` email and registration number to view only their own OD history. |
| **Event Coordinator** | Sign in to scan ID cards for their assigned events only and download event attendance. Cannot edit event timings, delete scans, or manage student lists. |
| **Admin** | Full access across events, coordinator assignments, Student Lists, On-spot toggle, scan deletions, IIC Member Status, school-wise segregation, and exports. |

---

Developed for **VIT-IST — Office of Innovation, Startup & Technology Transfer** by **Nithesh Kumar T**.
