AWS_REGION ?= us-east-1
ACCOUNT_ID ?=
EKS_VPC_ID ?=
CHAT_NAMESPACE ?= default
ECR_BASE = $(ACCOUNT_ID).dkr.ecr.$(AWS_REGION).amazonaws.com

# Install AWS Load Balancer Controller via Helm
install-alb-controller:
	@test -n "$(EKS_VPC_ID)" || { echo "Set EKS_VPC_ID"; exit 1; }
	helm repo add eks https://aws.github.io/eks-charts
	helm repo update
	helm upgrade --install aws-load-balancer-controller eks/aws-load-balancer-controller \
	  -n kube-system \
	  --set clusterName=chatapp-eks-cluster \
	  --set serviceAccount.create=false \
	  --set serviceAccount.name=aws-load-balancer-controller \
	  --set region=$(AWS_REGION) \
	  --set vpcId=$(EKS_VPC_ID)

SERVICES=gateway-websocket chat-message-service

.PHONY: login build tag push helm-deploy create-secrets

login:
	@test -n "$(ACCOUNT_ID)" || { echo "Set ACCOUNT_ID"; exit 1; }
	aws ecr get-login-password --region $(AWS_REGION) \
		| docker login --username AWS --password-stdin $(ECR_BASE)

build:
	@for service in $(SERVICES); do \
		echo "🔨 Building $$service..."; \
		docker build -t chatapp-$$service ./services/$$service; \
	done

tag:
	@for service in $(SERVICES); do \
		echo "🏷️  Tagging $$service..."; \
		docker tag chatapp-$$service:latest $(ECR_BASE)/chatapp-$$service:latest; \
	done

push: login build tag
	@for service in $(SERVICES); do \
		echo "🚀 Pushing $$service to ECR..."; \
		docker push $(ECR_BASE)/chatapp-$$service:latest; \
	done

helm-deploy:
	@test -n "$(ACCOUNT_ID)" || { echo "Set ACCOUNT_ID"; exit 1; }
	@for service in $(SERVICES); do \
		echo "📦 Deploying $$service via Helm..."; \
		helm upgrade --install chatapp-$$service ./deploy/helm/$$service \
		  --namespace "$(CHAT_NAMESPACE)" --create-namespace \
		  --set-string "image.repository=$(ECR_BASE)/chatapp-$$service"; \
	done

create-secrets:
	@for service in $(SERVICES); do \
		echo "🔐 Criando secret para $$service..."; \
		kubectl create secret generic $$service-secrets \
			--from-env-file=.env \
			--namespace "$(CHAT_NAMESPACE)" \
			--dry-run=client -o yaml | kubectl apply -f -; \
	done
