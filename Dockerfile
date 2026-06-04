# Step 1: Use an official lightweight Node runtime base image
FROM node:18-alpine

# Step 2: Set the execution path inside the isolated container
WORKDIR /usr/src/app

# Step 3: Copy dependency manifests over first
COPY package*.json ./

# Step 4: Install your production node modules dependencies
RUN npm install --production

# Step 5: Bundle your actual server source logic code layout
COPY . .

# Step 6: Inform the container layout environment of runtime ports
EXPOSE 8080

# Step 7: Launch the background execution server engine process
CMD [ "npm", "start" ]
