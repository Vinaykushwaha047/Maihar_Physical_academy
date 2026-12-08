
const express = require("express");
const bcrypt = require("bcrypt");
const crypto = require("crypto");
const db = require("../config/db");
const { verifyToken, trainerOnly } = require("../middleware/auth");

const router = express.Router();

// All routes require login
router.use(verifyToken);

// GET LOGGED-IN USER PROFILE
router.get("/me", async (req, res) => {
    try {
        const [rows] = await db.query(
            `SELECT id, full_name, username, email, phone, role,
                    course, batch, total_fees, paid_fees, profile_picture
             FROM users WHERE id = ?`,
            [req.user.id]
        );

        if (!rows.length) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        res.json({ success: true, user: rows[0] });

    } catch (error) {
        console.error(error);
        res.status(500).json({
            success: false,
            message: "Could not load profile"
        });
    }
});

// UPDATE TRAINER PROFILE
router.put("/profile", trainerOnly, async (req, res) => {
    try {
        const { name, username, phone, password, profilePicture } = req.body;

        const fullName = String(name || "").trim();
        const trainerUsername = String(username || "").trim();
        const trainerPhone = String(phone || "").trim();

        if (!fullName || !trainerUsername) {
            return res.status(400).json({
                success: false,
                message: "Name and username are required"
            });
        }

        if (
            password !== undefined &&
            password !== "" &&
            (typeof password !== "string" || password.length < 4)
        ) {
            return res.status(400).json({
                success: false,
                message: "Password must be at least 4 characters"
            });
        }

        const [existing] = await db.query(
            "SELECT id FROM users WHERE username = ? AND id <> ?",
            [trainerUsername, req.user.id]
        );

        if (existing.length) {
            return res.status(409).json({
                success: false,
                message: "That username is already in use"
            });
        }

        let sql = `
            UPDATE users SET
            full_name = ?,
            username = ?,
            phone = ?
        `;

        const params = [
            fullName,
            trainerUsername,
            trainerPhone || null
        ];

        if (
            Object.prototype.hasOwnProperty.call(req.body, "profilePicture")
        ) {
            sql += ", profile_picture = ?";
            params.push(profilePicture || null);
        }

        if (password) {
            const passwordHash = await bcrypt.hash(password, 12);
            sql += ", password_hash = ?";
            params.push(passwordHash);
        }

        sql += " WHERE id = ? AND role = 'trainer'";
        params.push(req.user.id);

        await db.query(sql, params);

        const [rows] = await db.query(
            `SELECT id, full_name, username, email, phone, role,
                    course, batch, total_fees, paid_fees, profile_picture
             FROM users
             WHERE id = ? AND role = 'trainer'`,
            [req.user.id]
        );

        if (!rows.length) {
            return res.status(404).json({
                success: false,
                message: "Trainer account not found"
            });
        }

        res.json({
            success: true,
            message: "Trainer profile updated successfully",
            user: rows[0]
        });

    } catch (error) {
        console.error("Trainer Profile Update Error:", error);

        res.status(500).json({
            success: false,
            message: "Could not update trainer profile"
        });
    }
});

// GET ALL STUDENTS
router.get("/students", trainerOnly, async (req, res) => {
    try {
        const [students] = await db.query(
            `SELECT id, full_name, username, phone, course, batch,
                    total_fees, paid_fees
             FROM users
             WHERE role = 'student'
             ORDER BY id DESC`
        );

        res.json({
            success: true,
            students
        });

    } catch (error) {
        console.error(error);

        res.status(500).json({
            success: false,
            message: "Could not load students"
        });
    }
});

// ADD STUDENT
router.post("/students", trainerOnly, async (req, res) => {
    try {
        const {
            name,
            full_name,
            username,
            password,
            phone,
            totalFees,
            paidFees,
            course,
            batch
        } = req.body;

        const studentName = (full_name || name || "").trim();
        const studentUsername = (username || "").trim();

        if (!studentName || !studentUsername || !password) {
            return res.status(400).json({
                success: false,
                message: "Name, username and password are required"
            });
        }

        if (password.length < 8) {
            return res.status(400).json({
                success: false,
                message: "Password must be at least 8 characters"
            });
        }

        const total = Number(totalFees || 0);
        const paid = 0;

        if (!Number.isFinite(total) || total < 0) {
            return res.status(400).json({
                success: false,
                message: "Please enter a valid total fee amount"
            });
        }

        if (Number(paidFees || 0) !== 0) {
            return res.status(400).json({
                success: false,
                message: "Use Receive Payment to record fees and generate a receipt"
            });
        }

        const [existing] = await db.query(
            "SELECT id FROM users WHERE username = ?",
            [studentUsername]
        );

        if (existing.length) {
            return res.status(409).json({
                success: false,
                message: "Username already exists"
            });
        }

        const passwordHash = await bcrypt.hash(password, 12);

        const [result] = await db.query(
            `INSERT INTO users
             (full_name, username, phone, password_hash, role,
              course, batch, total_fees, paid_fees)
             VALUES (?, ?, ?, ?, 'student', ?, ?, ?, ?)`,
            [
                studentName,
                studentUsername,
                phone || null,
                passwordHash,
                course || null,
                batch || null,
                total,
                paid
            ]
        );

        res.status(201).json({
            success: true,
            message: "Student added successfully",
            studentId: result.insertId
        });

    } catch (error) {
        console.error(error);

        res.status(500).json({
            success: false,
            message: "Could not add student"
        });
    }
});
   
// UPDATE STUDENT DETAILS
router.put("/students/:id", trainerOnly, async (req, res) => {
    try {
        const studentId = Number(req.params.id);

        if (!Number.isInteger(studentId) || studentId <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid student ID"
            });
        }

        const {
            name,
            full_name,
            username,
            password,
            phone,
            totalFees,
            paidFees,
            course,
            batch
        } = req.body;

        const [students] = await db.query(
            `SELECT id, full_name, username, phone,
                    password_hash, course, batch,
                    total_fees, paid_fees
             FROM users
             WHERE id = ? AND role = 'student'`,
            [studentId]
        );

        if (!students.length) {
            return res.status(404).json({
                success: false,
                message: "Student not found"
            });
        }

        const old = students[0];

        const studentName = String(
            full_name ?? name ?? old.full_name
        ).trim();

        const studentUsername = String(
            username ?? old.username
        ).trim().toLowerCase();

        if (!studentName || !studentUsername) {
            return res.status(400).json({
                success: false,
                message: "Name and username are required"
            });
        }

        if (
            password !== undefined &&
            password !== "" &&
            (typeof password !== "string" || password.length < 8)
        ) {
            return res.status(400).json({
                success: false,
                message: "Password must be at least 8 characters"
            });
        }

        const [existing] = await db.query(
            `SELECT id FROM users
             WHERE username = ? AND id <> ?
             LIMIT 1`,
            [studentUsername, studentId]
        );

        if (existing.length) {
            return res.status(409).json({
                success: false,
                message: "Username already exists"
            });
        }

        const oldTotal = Number(old.total_fees || 0);
        const oldPaid = Number(old.paid_fees || 0);

        if (paidFees !== undefined && Number(paidFees) !== oldPaid) {
            return res.status(403).json({
                success: false,
                message: "Paid fees cannot be edited. Use Receive Payment instead."
            });
        }

        const total = totalFees === undefined ? oldTotal : Number(totalFees);

        if (!Number.isFinite(total) || total < 0 || total < oldPaid) {
            return res.status(400).json({
                success: false,
                message: "Please enter a valid total fee amount"
            });
        }

        if (oldPaid > 0 && total !== oldTotal) {
            return res.status(403).json({
                success: false,
                message: "Total fees are locked after the first payment"
            });
        }

        const studentPhone = phone === undefined
            ? old.phone
            : (String(phone).trim() || null);

        const studentCourse = course === undefined
            ? old.course
            : (course || null);

        const studentBatch = batch === undefined
            ? old.batch
            : (batch || null);

        let passwordHash = old.password_hash;

        if (password) {
            passwordHash = await bcrypt.hash(password, 12);
        }

        await db.query(
            `UPDATE users SET
             full_name = ?,
             username = ?,
             phone = ?,
             password_hash = ?,
             total_fees = ?,
             course = ?,
             batch = ?
             WHERE id = ? AND role = 'student'`,
            [
                studentName,
                studentUsername,
                studentPhone,
                passwordHash,
                total,
                studentCourse,
                studentBatch,
                studentId
            ]
        );

        res.json({
            success: true,
            message: "Student updated successfully"
        });

    } catch (error) {
        console.error("Update Student Error:", error);

        res.status(500).json({
            success: false,
            message: "Could not update student"
        });
    }
});


// DELETE STUDENT
router.delete("/students/:id", trainerOnly, async (req, res) => {
    const connection = await db.getConnection();

    try {
        const studentId = Number(req.params.id);

        await connection.beginTransaction();

        const [students] = await connection.query(
            "SELECT id FROM users WHERE id = ? AND role = 'student'",
            [studentId]
        );

        if (!students.length) {
            await connection.rollback();

            return res.status(404).json({
                success: false,
                message: "Student not found"
            });
        }

        const [paymentRows] = await connection.query(
            "SELECT COUNT(*) AS payment_count FROM fee_payments WHERE student_id = ?",
            [studentId]
        );

        if (Number(paymentRows[0].payment_count) > 0) {
            await connection.rollback();

            return res.status(409).json({
                success: false,
                message: "This student has payment receipts. The student cannot be deleted so the receipt history remains safe."
            });
        }

        await connection.query(
            "DELETE FROM attendance WHERE student_id = ?",
            [studentId]
        );

        await connection.query(
            "DELETE FROM users WHERE id = ? AND role = 'student'",
            [studentId]
        );

        await connection.commit();

        res.json({
            success: true,
            message: "Student deleted successfully"
        });

    } catch (error) {
        await connection.rollback();
        console.error(error);

        res.status(500).json({
            success: false,
            message: "Could not delete student"
        });

    } finally {
        connection.release();
    }
});


// GET ATTENDANCE
router.get("/attendance", async (req, res) => {
    try {
        const { date } = req.query;

        if (req.user.role === "trainer") {
            let sql = `
                SELECT a.id, a.student_id, u.full_name, u.username,
                       a.attendance_date, a.status, a.remarks
                FROM attendance a
                JOIN users u ON u.id = a.student_id
                WHERE u.role = 'student'
            `;

            const params = [];

            if (date) {
                sql += " AND a.attendance_date = ?";
                params.push(date);
            }

            sql += " ORDER BY a.attendance_date DESC, u.full_name ASC";

            const [rows] = await db.query(sql, params);

            return res.json({
                success: true,
                attendance: rows
            });
        }

        let sql = `
            SELECT id, student_id, attendance_date, status, remarks
            FROM attendance
            WHERE student_id = ?
        `;

        const params = [req.user.id];

        if (date) {
            sql += " AND attendance_date = ?";
            params.push(date);
        }

        sql += " ORDER BY attendance_date DESC";

        const [rows] = await db.query(sql, params);

        res.json({
            success: true,
            attendance: rows
        });

    } catch (error) {
        console.error(error);

        res.status(500).json({
            success: false,
            message: "Could not load attendance"
        });
    }
});


// MARK ATTENDANCE
router.post("/attendance", trainerOnly, async (req, res) => {
    try {
        const { studentId, date, status, remarks } = req.body;

        if (
            !studentId ||
            !date ||
            !["present", "absent"].includes(status)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid attendance details"
            });
        }

        const [students] = await db.query(
            "SELECT id FROM users WHERE id = ? AND role = 'student'",
            [studentId]
        );

        if (!students.length) {
            return res.status(404).json({
                success: false,
                message: "Student not found"
            });
        }

        await db.query(
            `INSERT INTO attendance
             (student_id, trainer_id, attendance_date, status, remarks)
             VALUES (?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
             status = VALUES(status),
             remarks = VALUES(remarks),
             trainer_id = VALUES(trainer_id)`,
            [
                studentId,
                req.user.id,
                date,
                status,
                remarks || null
            ]
        );

        res.json({
            success: true,
            message: "Attendance saved successfully"
        });

    } catch (error) {
        console.error(error);

        res.status(500).json({
            success: false,
            message: "Could not save attendance"
        });
    }
});


// GET NOTICES
router.get("/notices", async (req, res) => {
    try {
        const [notices] = await db.query(
            `SELECT n.id, n.title, n.body, n.created_at,
                    u.full_name AS trainer_name
             FROM notices n
             LEFT JOIN users u ON u.id = n.trainer_id
             ORDER BY n.created_at DESC`
        );

        res.json({
            success: true,
            notices
        });

    } catch (error) {
        console.error(error);

        res.status(500).json({
            success: false,
            message: "Could not load notices"
        });
    }
});


// ADD NOTICE
router.post("/notices", trainerOnly, async (req, res) => {
    try {
        const { title, body } = req.body;

        if (!title || !body) {
            return res.status(400).json({
                success: false,
                message: "Title and message are required"
            });
        }

        const [result] = await db.query(
            "INSERT INTO notices (title, body, trainer_id) VALUES (?, ?, ?)",
            [title.trim(), body.trim(), req.user.id]
        );

        res.status(201).json({
            success: true,
            message: "Notice added successfully",
            noticeId: result.insertId
        });

    } catch (error) {
        console.error(error);

        res.status(500).json({
            success: false,
            message: "Could not add notice"
        });
    }
});


// DELETE NOTICE
router.delete("/notices/:id", trainerOnly, async (req, res) => {
    try {
        await db.query(
            "DELETE FROM notices WHERE id = ?",
            [req.params.id]
        );

        res.json({
            success: true,
            message: "Notice deleted successfully"
        });

    } catch (error) {
        console.error(error);

        res.status(500).json({
            success: false,
            message: "Could not delete notice"
        });
    }
});


// UPDATE FEES
router.put("/fees/:id", trainerOnly, async (req, res) => {
    try {
        const studentId = Number(req.params.id);
        const total = Number(req.body.totalFees);

        if (
            !Number.isInteger(studentId) ||
            studentId <= 0 ||
            !Number.isFinite(total) ||
            total < 0
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid fee details"
            });
        }

        const [result] = await db.query(
            `UPDATE users
             SET total_fees = ?
             WHERE id = ?
             AND role = 'student'
             AND paid_fees = 0`,
            [total, studentId]
        );

        if (!result.affectedRows) {
            return res.status(403).json({
                success: false,
                message: "Fees cannot be changed after the first payment, or student was not found"
            });
        }

        res.json({
            success: true,
            message: "Total fees updated successfully"
        });

    } catch (error) {
        console.error(error);

        res.status(500).json({
            success: false,
            message: "Could not update fees"
        });
    }
});


// RECEIVE PAYMENT AND CREATE PERMANENT RECEIPT
router.post("/payments", trainerOnly, async (req, res) => {
    const connection = await db.getConnection();

    try {
        const studentId = Number(req.body.studentId);
        const amount = Number(req.body.amount);
        const paymentMode = String(req.body.paymentMode || "").toLowerCase();

        if (
            !Number.isInteger(studentId) ||
            studentId <= 0 ||
            !Number.isFinite(amount) ||
            amount <= 0 ||
            !["cash", "upi"].includes(paymentMode)
        ) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid payment amount and choose Cash or UPI"
            });
        }

        await connection.beginTransaction();

        const [students] = await connection.query(
            `SELECT id, full_name, total_fees, paid_fees
             FROM users
             WHERE id = ? AND role = 'student'
             FOR UPDATE`,
            [studentId]
        );

        if (!students.length) {
            await connection.rollback();

            return res.status(404).json({
                success: false,
                message: "Student not found"
            });
        }

        const student = students[0];
        const totalFees = Number(student.total_fees || 0);
        const previousPaid = Number(student.paid_fees || 0);
        const remaining = Math.max(0, totalFees - previousPaid);

        if (amount > remaining) {
            await connection.rollback();

            return res.status(400).json({
                success: false,
                message: `Payment cannot exceed remaining balance of ₹${remaining.toFixed(2)}`
            });
        }

        const newPaid = Number((previousPaid + amount).toFixed(2));
        const balanceAfter = Number((totalFees - newPaid).toFixed(2));

        const receiptNumber =
            `MPA-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

        const [insertResult] = await connection.query(
            `INSERT INTO fee_payments
             (receipt_number, student_id, trainer_id, amount,
              payment_mode, total_fees, previous_paid, balance_after)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                receiptNumber,
                studentId,
                req.user.id,
                amount,
                paymentMode,
                totalFees,
                previousPaid,
                balanceAfter
            ]
        );

        await connection.query(
            `UPDATE users
             SET paid_fees = ?
             WHERE id = ? AND role = 'student'`,
            [newPaid, studentId]
        );

        await connection.commit();

        res.status(201).json({
            success: true,
            message: "Payment recorded and receipt generated successfully",
            paymentId: insertResult.insertId,
            receiptNumber
        });

    } catch (error) {
        await connection.rollback();

        console.error("Receive Payment Error:", error);

        res.status(500).json({
            success: false,
            message: "Could not record payment"
        });

    } finally {
        connection.release();
    }
});


// GET PAYMENT RECEIPTS
// Trainer sees all receipts; student sees only their own receipts.
router.get("/payments", async (req, res) => {
    try {
        let sql = `
            SELECT
                p.id,
                p.receipt_number,
                p.student_id,
                p.trainer_id,
                p.amount,
                p.payment_mode,
                p.total_fees,
                p.previous_paid,
                p.balance_after,
                p.created_at,
                s.full_name AS student_name,
                s.username AS student_username,
                t.full_name AS trainer_name
            FROM fee_payments p
            JOIN users s ON s.id = p.student_id
            LEFT JOIN users t ON t.id = p.trainer_id
        `;

        const params = [];

        if (req.user.role === "student") {
            sql += " WHERE p.student_id = ?";
            params.push(req.user.id);
        }

        sql += " ORDER BY p.created_at DESC, p.id DESC";

        const [payments] = await db.query(sql, params);

        res.json({
            success: true,
            payments
        });

    } catch (error) {
        console.error("Load Payment Receipts Error:", error);

        res.status(500).json({
            success: false,
            message: "Could not load payment receipts"
        });
    }
});


// EXPORT ROUTER
module.exports = router;
