# 🚌 Chennai MTC Bus Journey Finder

A responsive web-based application that helps users find Chennai MTC bus journeys by searching for starting and destination stops. It provides scheduled bus timings, route details, fare comparisons and interactive route maps.

The project includes a **Web Interface, REST API and Terminal CLI**, built using Node.js without external npm dependencies.

<img width="1672" height="941" alt="image" src="https://github.com/user-attachments/assets/3357b99d-f843-4e14-8354-14b94277c91c" />






## 🚀 Live Application

| Resource | Link |
|---|---|
| 🌐 Frontend UI | [MTC Bus Journey Finder](https://mtc-bus-frontend.onrender.com/) |
| ⚙️ Backend API | [API Server](https://mtc-bus.onrender.com) |
| 📖 API Documentation | [Swagger UI](https://mtc-bus.onrender.com/docs) |
| 📄 OpenAPI Specification | [OpenAPI JSON](https://mtc-bus.onrender.com/openapi.json) |
| 💚 Server Health | [Health Check](https://mtc-bus.onrender.com/health) |



## ✨ Features

### Web Application
- Search starting and destination bus stops.
- Typo-tolerant stop suggestions.
- Search buses directly by route number.
- Swap starting and destination locations.
- Find direct and transfer-based journeys.
- Compare multiple available bus journeys.
- View departure time, arrival time and journey duration.
- Compare Ordinary, A/C, Deluxe and Express fares.
- Select boarding and destination stops for fare calculation.
- View the next 24-hour timetable.
- Explore routes using an interactive map.
- Switch between light and dark themes.
- Responsive design for desktop and mobile.

### Backend & API
- REST API for journeys, stops, routes and fares.
- Journey planning with up to two transfers.
- Scheduled riding, waiting and walking time calculations.
- Official MTC stage-wise fare calculation.
- Category-specific and concession fares.
- Optional API key authentication.
- CORS and rate limiting.
- Swagger/OpenAPI documentation.

### Terminal CLI
- Interactive journey search.
- Search buses between two locations.
- Find bus stops and route information.
- View journey alternatives.
- Generate JSON output.

## 🛠️ Tech Stack

| Technology | Purpose |
|---|---|
| HTML5 | Frontend structure |
| CSS3 & Tailwind CSS | UI styling |
| JavaScript | Frontend interactions |
| Node.js | Backend and REST API |
| Leaflet | Interactive route maps |
| OpenStreetMap | Map data |
| Swagger / OpenAPI | API documentation |
| GTFS | Bus timetable and route data |

**Dependencies:** Node.js built-in modules. No external npm dependencies are required.

## 🚀 Live Application

| Resource | Link |
|---|---|
| Web Application | [MTC Bus Journey Finder](https://mtc-bus.onrender.com/) |
| REST API | [API Server](https://mtc-bus.onrender.com) |
| API Documentation | [Swagger UI](https://mtc-bus.onrender.com/docs) |
| OpenAPI Specification | [OpenAPI JSON](https://mtc-bus.onrender.com/openapi.json) |
| Server Health | [Health Check](https://mtc-bus.onrender.com/health) |

## 💻 Getting Started

### Requirements
- Node.js 18 or newer
- Git

### 1. Clone the repository

```bash
git clone https://github.com/hariniik283/MTC-BUS.git
```

### 2. Navigate to the backend directory

```bash
cd MTC-BUS/MTC-Bus/mtc-bus-cli
```

### 3. Start the application

```bash
npm start
```

### 4. Open in your browser

```text
http://localhost:3000/
```

The application serves the web frontend and API from the same Node.js server.

## 📡 API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/stops` | Search bus stops |
| GET | `/api/routes` | Search bus routes |
| GET / POST | `/api/journey` | Find available journeys |
| GET | `/api/route-map` | Retrieve route map details |
| GET | `/api/timetable` | Get the next 24-hour timetable |
| GET | `/api/route-fare` | Calculate segment fares |
| GET | `/health` | Check server status |
| GET | `/docs` | Swagger documentation |

### Example: Search for a Journey

```http
GET /api/journey?from=Tambaram&to=Broadway&time=09:30
```

The API returns available journey options with information such as travel duration, fare and number of transfers.

## 📂 Project Structure

```text
MTC-BUS/
│
├── MTC-Bus/
│   │
│   ├── frontend/
│   │   ├── index.html
│   │   ├── css/
│   │   │   └── style.css
│   │   └── js/
│   │       ├── api.js
│   │       ├── app.js
│   │       ├── route-map.js
│   │       └── ui.js
│   │
│   └── mtc-bus-cli/
│       ├── bin/
│       ├── data/
│       ├── docs/
│       ├── scripts/
│       ├── src/
│       ├── test/
│       └── package.json
│
├── README.md
└── LICENSE
```

## 🧪 Testing

Run the project tests using:

```bash
npm test
```

Tests cover:
- Journey planning.
- Fare calculations.
- Stop and route searching.
- CLI functionality.
- HTTP server and API responses.
- API security and rate limiting.
- OpenAPI validation.

## 📊 Data Sources

The application uses:

- Chennai GTFS community-compiled timetable data.
- MTC fare information (G.O. Ms. No. 48, dated 28-01-2018).
- GTFS feed snapshot: 30 March 2026.

**Dataset information:**
- 3,862 route patterns.
- 5,546 bus stops.

## ⚠️ Limitations

- Journey timings are based on scheduled GTFS data, not live GPS.
- Traffic delays are not included.
- Timetable data does not update automatically.
- Route-map positions are estimates, not live vehicle locations.
- Some route stage counts are estimated where exact information is unavailable.
- Metro and live vehicle tracking are outside the project scope.

## 👩‍💻 Developer

**Harini**

GitHub: [@hariniik283](https://github.com/hariniik283)

## 📄 License

This project is licensed under the MIT License. See the [LICENSE](LICENSE) file for details.
