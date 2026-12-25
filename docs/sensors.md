# Sensor monitoring

Open **Prevention** and select a property. A household owner can add a sensor, select its measurement and report interval, and optionally link it to equipment in the same property. Editors can import readings. Each sensor has a trend, baseline, and its own alerts. The manual reading form also remains available.

## Set up automated ingestion

1. Select **Enable ingestion** on the desired property. Each property's automated ingestion starts off.
2. Select a sensor and expand **Connect an automated source**. Copy its sensor ID and issue a credential. The app displays the new credential once.
3. Configure the sender with the sensor endpoint and bearer credential. Use `http://127.0.0.1:3000` when the sender is on the same computer. Use the application's HTTPS origin for a sender on another machine. Set `HOUSEMAINTENANCE_PUBLIC_ORIGIN` to that HTTPS origin when serving through a reverse proxy.
4. Select **Test ingestion** or send a request in test mode. This validates the bearer, property permission, and reading format without adding readings.

Use a separate credential for each sensor. The credential can submit readings only to its assigned sensor and cannot sign in to the workspace. Pausing an individual sensor or its property's ingestion suspends device submissions. Replace or revoke a credential to end access with the previous credential. Managed backups preserve sensor settings and history. After restoring one, issue fresh credentials for connected devices.

## Home Assistant example

This example submits an attic humidity entity every 15 minutes. In House Maintenance, create a humidity sensor with a 15-minute interval. Replace the sample sensor ID with the ID from the app. Use a unique command name and separate secrets for each additional sensor. Add the command to `configuration.yaml`. [Home Assistant RESTful Command](https://www.home-assistant.io/integrations/rest_command/)

```yaml
rest_command:
  house_maintenance_attic_humidity:
    url: !secret house_maintenance_ingest_url
    method: POST
    headers:
      authorization: !secret house_maintenance_attic_bearer
    content_type: application/json
    payload: >-
      {{ {"sensorId": "REPLACE_WITH_SENSOR_ID",
          "readings": [{"value": value | float,
                        "recordedAt": recorded_at,
                        "unit": "%"}]} | to_json }}
```

Add the private values to your Home Assistant `secrets.yaml`.

```yaml
house_maintenance_ingest_url: "https://your-house-maintenance.example/api/sensors/ingest"
house_maintenance_attic_bearer: "Bearer REPLACE_WITH_SENSOR_CREDENTIAL"
```

Append this entry to `automations.yaml` and replace `sensor.attic_humidity` with your entity ID. The automation uses the time the entity last reported. Repeating the same observation on a later poll is safe because the timestamp and value are identical. Periodic reporting from the entity gives the most consistent coverage. [Home Assistant Time Pattern](https://www.home-assistant.io/triggers/time_pattern/), [Home Assistant State Object](https://www.home-assistant.io/docs/configuration/state_object/)

```yaml
- id: house_maintenance_attic_humidity
  alias: Send attic humidity to House Maintenance
  triggers:
    - trigger: time_pattern
      minutes: "/15"
  conditions:
    - condition: template
      value_template: "{{ is_number(states('sensor.attic_humidity')) }}"
  actions:
    - action: rest_command.house_maintenance_attic_humidity
      data:
        value: "{{ states('sensor.attic_humidity') }}"
        recorded_at: "{{ states.sensor.attic_humidity.last_reported.isoformat() }}"
```

Reload the RESTful Command integration and the automation after validating your Home Assistant configuration. Check **Recent readings** in House Maintenance after the first scheduled submission.

## HTTP contract

```http
POST /api/sensors/ingest HTTP/1.1
Host: your-house-maintenance.example
Authorization: Bearer REPLACE_WITH_SENSOR_CREDENTIAL
Content-Type: application/json

{"sensorId":"REPLACE_WITH_SENSOR_ID","mode":"test","readings":[{"recordedAt":"2026-01-15T10:00:00+01:00","value":52,"unit":"%"}]}
```

Omit `mode` to store the readings. Provide 1–250 values per request within a 96 KiB JSON body. Values must be finite JSON numbers. Timestamps require seconds and a UTC offset or `Z`. The server stores UTC timestamps at millisecond precision and accepts up to five minutes of future clock skew. The trend and evidence display dates in the property time zone.

| Sensor | Default unit | Additional accepted API units |
| --- | --- | --- |
| Humidity | `%` | |
| Temperature | `°C` | `°F` |
| Water flow | `L/min` | `US gal/min` |
| Energy | `kWh` per reporting interval | `Wh` |

For energy, send use for one fixed reporting interval. Calculate the interval's usage from a cumulative meter before sending it. Register a separate sensor if the energy reporting interval changes after storing readings.

Identical observations for the same instant are counted as duplicates. This works across offsets and supported unit conversions. Conflicting values for one sensor and instant return `409` and reject the entire batch. Successful requests return `{ "added": 1, "duplicates": 0, "test": false }` with `201` for new writes and `200` for duplicate-only or test requests. In test mode the counts reflect duplicates within the submitted batch. An owner or editor can preview a batch against stored readings. A missing, revoked or mismatched credential returns `401`. A paused sensor, opted-out property or disallowed transport returns `403`.

An owner can use `GET /api/sensors/token?propertyId=…&sensorId=…` to check whether a credential is issued. `POST /api/sensors/token` accepts the same identifiers and `action` of `issue` or `revoke`. The issue response is `{ "active": true, "token": "…" }`. The credential is returned only in that response.

## Preview and import a file

Select a sensor and expand **Import readings**. Use a JSON array with the same reading elements as the HTTP API, or upload or paste a simple CSV file with this structure.

```csv
recordedAt,value,unit
2026-01-15T10:00:00+01:00,52,%
2026-01-15T10:15:00+01:00,53,%
```

The preview shows normalized values and duplicate counts. Imports validate the entire batch again against the current data. API clients can preview by calling `POST /api/sensors/import` with an owner or editor session and `{ "propertyId": "…", "sensorId": "…", "readings": [...] }`. To save, use the workspace `importSensorReadings` command with the same fields.

## How alerts use the baseline

The trend shows 24 hours, 7 days or 30 days of observations. The baseline uses the median of daily medians from up to 28 days of prior history, excluding at least the last 12 hours and four reporting intervals of data. It requires at least eight earlier observations across at least three dates in the property time zone. Higher historical day-to-day variation raises the observation threshold for humidity, temperature, and energy. The chart and alert evidence use the sensor's canonical unit.

| Observation | Evidence required |
| --- | --- |
| Sustained water flow | At least 30 minutes at or above the higher of 0.2 L/min and 150% of the baseline. This rule uses sensors with a reporting interval of 15 minutes or less. |
| High humidity | At least two hours that are at or above 65% relative humidity and at least eight percentage points above the baseline. |
| Higher or lower temperature | At least 30 minutes and 1.5 reporting intervals at least 4 °C on one side of the baseline. |
| Higher energy use | At least 1.5 reporting intervals above the baseline by at least 30% and 0.05 kWh per interval. |

Every alert requires at least three readings in a run. A gap larger than two reporting intervals breaks the run. Fresh observations can open alerts, including a delayed reading that completes a fresh run. Historical-only backfills build context for future observations. Dismissal is kept for a continuing episode. The alert links to its supporting readings and describes a practical follow-up. The same evidence remains available under **Dismissed alerts**.

Use **Add review task** to create a due-today maintenance task from an open alert. The server saves one task per alert and includes the explanation in its reason. The task can be assigned, scheduled and completed like other work. **Dismiss** is a separate acknowledgement. A dismissed alert retains its supporting readings.

Run the local fixture with `node scripts/test-sensors.mjs`. It uses a temporary SQLite database and synthetic observations.
