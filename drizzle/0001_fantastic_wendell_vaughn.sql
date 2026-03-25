CREATE TABLE `findings` (
	`id` int AUTO_INCREMENT NOT NULL,
	`studyId` int NOT NULL,
	`category` enum('lesion','fracture','crack','bone_loss','cyst','periapical','impaction','resorption','calcification','other') NOT NULL,
	`severity` enum('low','medium','high','critical') NOT NULL DEFAULT 'medium',
	`description` text,
	`location` varchar(256),
	`regionOfInterest` json,
	`confidence` float,
	`confirmed` boolean DEFAULT false,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `findings_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `measurements` (
	`id` int AUTO_INCREMENT NOT NULL,
	`studyId` int NOT NULL,
	`userId` int NOT NULL,
	`type` enum('distance','angle','area','density') NOT NULL,
	`label` varchar(128),
	`value` float,
	`unit` varchar(16),
	`points` json,
	`sliceIndex` int,
	`plane` enum('axial','coronal','sagittal','transaxial'),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `measurements_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `reports` (
	`id` int AUTO_INCREMENT NOT NULL,
	`studyId` int NOT NULL,
	`userId` int NOT NULL,
	`status` enum('draft','pending_review','approved','rejected') NOT NULL DEFAULT 'draft',
	`content` json,
	`fullText` text,
	`pdfUrl` text,
	`docxUrl` text,
	`aiAnalysis` text,
	`conclusion` text,
	`signedBy` varchar(256),
	`signedAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `reports_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `studies` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`patientName` varchar(256),
	`patientId` varchar(128),
	`patientBirthDate` varchar(32),
	`patientSex` varchar(8),
	`studyDate` varchar(32),
	`studyDescription` varchar(512),
	`institutionName` varchar(256),
	`referringPhysician` varchar(256),
	`studyInstanceUid` varchar(128),
	`modality` varchar(16),
	`sliceCount` int DEFAULT 0,
	`status` enum('uploading','processing','ready','analyzing','analyzed','error') NOT NULL DEFAULT 'uploading',
	`sliceUrls` json,
	`volumeMetadata` json,
	`thumbnailUrl` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `studies_id` PRIMARY KEY(`id`)
);
