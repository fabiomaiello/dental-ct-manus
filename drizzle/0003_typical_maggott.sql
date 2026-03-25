CREATE TABLE `analysisSessions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`currentStep` enum('exam_purpose','report_template','upload_dicom','analyzing','results') NOT NULL DEFAULT 'exam_purpose',
	`examPurpose` enum('implant','endodontics','periodontics','orthodontics','third_molar','pathology','general'),
	`examOptions` json,
	`reportTemplateId` int,
	`studyId` int,
	`reportId` int,
	`status` enum('in_progress','completed','cancelled') NOT NULL DEFAULT 'in_progress',
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `analysisSessions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `examTemplates` ADD `specialties` json;--> statement-breakpoint
ALTER TABLE `reports` ADD `sessionId` int;--> statement-breakpoint
ALTER TABLE `studies` ADD `sessionId` int;