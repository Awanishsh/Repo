import express from "express";
import multer from "multer";
import fs from "fs";
import dicomParser from "dicom-parser";
import { Sequelize, DataTypes } from "sequelize";

const app = express();
app.use(express.json());

/* =========================
   DATABASE (PostgreSQL)
========================= */
const sequelize = new Sequelize("radiology_db", "postgres", "password", {
  host: "localhost",
  dialect: "postgres",
  logging: false
});

const Study = sequelize.define("Study", {
  patient_name: {
    type: DataTypes.STRING,
    defaultValue: "Unknown"
  },
  mrn: DataTypes.STRING,
  accession_number: DataTypes.STRING,
  modality: DataTypes.STRING,
  study_date: DataTypes.STRING,
  priority: {
    type: DataTypes.STRING,
    defaultValue: "ROUTINE"
  },
  status: {
    type: DataTypes.STRING,
    defaultValue: "NEW"
  },
  study_instance_uid: {
    type: DataTypes.STRING,
    unique: true
  }
});

/* =========================
   FILE UPLOAD (MULTER)
========================= */
const upload = multer({
  dest: "uploads/",
  limits: { fileSize: 1024 * 1024 * 100 } // 100MB
});

/* =========================
   WORKFLOW RULES
========================= */
const ALLOWED_TRANSITIONS = {
  NEW: ["ASSIGNED"],
  ASSIGNED: ["IN_PROGRESS"],
  IN_PROGRESS: ["REPORTED"],
  REPORTED: []
};

/* =========================
   UPLOAD DICOM
========================= */
app.post("/upload-study", upload.single("file"), async (req, res) => {
  try {
    if (!req.file || !req.file.originalname.endsWith(".dcm")) {
      return res.status(400).json({ message: "Please upload a DICOM (.dcm) file" });
    }

    const buffer = fs.readFileSync(req.file.path);
    const dataSet = dicomParser.parseDicom(buffer);

    const studyData = {
      patient_name: dataSet.string("x00100010") || "Unknown",
      mrn: dataSet.string("x00100020"),
      accession_number: dataSet.string("x00080050"),
      modality: dataSet.string("x00080060"),
      study_date: dataSet.string("x00080020"),
      study_instance_uid: dataSet.string("x0020000D")
    };

    if (!studyData.study_instance_uid) {
      return res.status(400).json({ message: "Invalid DICOM file" });
    }

    const study = await Study.create(studyData);
    res.status(201).json(study);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/* =========================
   GET WORKLIST
========================= */
app.get("/studies", async (req, res) => {
  const studies = await Study.findAll({ order: [["createdAt", "DESC"]] });
  res.json(studies);
});

/* =========================
   UPDATE STATUS
========================= */
app.patch("/studies/:id/status", async (req, res) => {
  const { status } = req.body;
  const study = await Study.findByPk(req.params.id);

  if (!study) {
    return res.status(404).json({ message: "Study not found" });
  }

  if (!ALLOWED_TRANSITIONS[study.status].includes(status)) {
    return res.status(400).json({
      message: `Invalid transition from ${study.status} to ${status}`
    });
  }

  study.status = status;
  await study.save();
  res.json(study);
});

/* =========================
   START SERVER
========================= */
const PORT = 5000;

sequelize.sync().then(() => {
  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
});
