
const mysql = require("mysql2/promise");
const fs = require("fs");
const path = require("path");
require("dotenv").config();

// Load TiDB CA certificate
const caPath = path.join(__dirname, "..", "isrgrootx1.pem");
const caCertificate = fs.readFileSync(caPath, "utf8");

const db = mysql.createPool({
    host: process.env.DB_HOST,
    port: process.env.DB_PORT,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,

    ssl: {
        minVersion: "TLSv1.2",
        ca: caCertificate,
        rejectUnauthorized: true
    },

    enableCleartextPlugin: true,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

module.exports = db;
