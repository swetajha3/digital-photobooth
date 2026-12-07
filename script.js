let selectedFrames = 0;

const startButton = document.getElementById("start");
const landing = document.getElementById("landing");
const gridSelection = document.getElementById("grid-selection");

startButton.addEventListener("click", () => {
  landing.hidden = true;
  gridSelection.hidden = false;
});

const strips = document.querySelectorAll(".strip-option");

strips.forEach((strip) => {
  strip.addEventListener("click", () => {

    strips.forEach((item) => {
      item.classList.remove("selected");
    });

    strip.classList.add("selected");

    selectedFrames = Number(strip.dataset.frames);

    console.log(selectedFrames);
    continueButton.disabled = false;
  });
});

const continueButton = document.getElementById("continue");
const cameraSection = document.getElementById("camera-section");
continueButton.addEventListener("click", () => {
    gridSelection.hidden = true;
    cameraSection.hidden = false;
    document.getElementById("frame-count").textContent = selectedFrames;
});
const camera = document.getElementById("camera");
const enableCamera = document.getElementById("enable-camera");
const captureButton = document.getElementById("capture");

enableCamera.addEventListener("click", async () => {
  try {
    captureButton.hidden = false;
    const stream = await navigator.mediaDevices.getUserMedia({
      video: true
    });

    camera.srcObject = stream;

  } catch (error) {
    console.error("Camera access failed:", error);
    alert("Could not access your camera. Please check permissions.");
  }
});

const countdownDisplay = document.getElementById("countdown");
const capturedPhotos = document.getElementById("captured-photos");

captureButton.addEventListener("click", async () => {

captureButton.hidden = true;

  for (let i = 0; i < selectedFrames; i++) {
    
    for (let count = 3; count > 0; count--) {
      countdownDisplay.textContent = count;

      await new Promise(resolve => setTimeout(resolve, 1000));
    }

    countdownDisplay.textContent = "CLICK!";

    const imageData = takePhoto();
displayPhoto(imageData);
    await new Promise(resolve => setTimeout(resolve, 500));
  }

 countdownDisplay.hidden = true;
developing.hidden = false;

await new Promise(resolve => setTimeout(resolve, 3000));

developing.hidden = true;
capturedPhotos.hidden = false;
downloadButton.hidden = false;
captureButton.hidden = true;
});

function takePhoto() {
  const canvas = document.createElement("canvas");

  canvas.width = camera.videoWidth;
  canvas.height = camera.videoHeight;

  const context = canvas.getContext("2d");

context.filter = filters[selectedFilter];
context.drawImage(camera, 0, 0);
context.filter = "none";

  return canvas.toDataURL("image/png");
}


function displayPhoto(imageData) {
  const img = document.createElement("img");

  img.src = imageData;
  img.classList.add("captured-photo");

  capturedPhotos.appendChild(img);
}


function downloadPhotostrip() {
  const photos = capturedPhotos.querySelectorAll("img");

  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");

  const photoWidth = 480;
  const photoHeight = 360;
  const gap = 12;
  const padding = 36;

  canvas.width = photoWidth + padding * 2;
  canvas.height =
    photos.length * photoHeight +
    (photos.length - 1) * gap +
    padding * 2 + 50;

  context.fillStyle = "#e8dcc8";
  context.fillRect(0, 0, canvas.width, canvas.height);

  photos.forEach((photo, index) => {
    context.drawImage(
      photo,
      padding,
      padding + index * (photoHeight + gap),
      photoWidth,
      photoHeight
    );
  });

  context.fillStyle = "#51463c";
  context.font = "20px sans-serif";
  context.textAlign = "center";
  context.fillText(
    "MEMORY BOOTH",
    canvas.width / 2,
    canvas.height - 20
  );

  const link = document.createElement("a");
  link.download = "my-photostrip.png";
  link.href = canvas.toDataURL("image/png");
  link.click();
}

const downloadButton = document.getElementById("download");

downloadButton.addEventListener("click", downloadPhotostrip);
const developing = document.getElementById("developing");

const filterOptions = document.querySelectorAll(".filter-option");

const filters = {
  normal: "none",
  noir: "grayscale(100%) contrast(130%)",
  warm: "sepia(25%) saturate(130%)",
  faded: "contrast(85%) brightness(110%) saturate(75%)",
  sepia: "sepia(80%)",
  soft: "brightness(110%) saturate(80%)"
};

let selectedFilter = "normal";

filterOptions.forEach((option) => {
  option.addEventListener("click", () => {

    filterOptions.forEach((item) => {
      item.classList.remove("active");
    });

    option.classList.add("active");

    selectedFilter = option.dataset.filter;

    camera.style.filter = filters[selectedFilter];
  });
});
const cursor = document.createElement("div");
cursor.classList.add("custom-cursor");
document.body.appendChild(cursor);

document.addEventListener("mousemove", (e) => {
  cursor.style.left = `${e.clientX}px`;
  cursor.style.top = `${e.clientY}px`;
});

document.querySelectorAll("a, button").forEach(el => {
  el.addEventListener("mouseenter", () => cursor.classList.add("hover"));
  el.addEventListener("mouseleave", () => cursor.classList.remove("hover"));
});
